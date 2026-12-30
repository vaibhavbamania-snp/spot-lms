import { Router, Request, Response, NextFunction } from 'express';
import { ClassStatus, NotificationType, ResourceType, UserRole } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uploadMiddleware } from '../middleware/upload';
import { uploadRateLimiter } from '../middleware/rateLimit';
import { AppError, ForbiddenError, NotFoundError } from '../utils/errors';
import { recordAuditLog } from '../utils/audit';
import { isSafeUrl } from '../utils/sanitize';
import { parseVideoSource } from '../services/video';
import { saveUploadedFile } from '../services/storage';
import { createNotification, notifyCourseStudents } from '../services/notifications';
import { buildCsv, buildPdfReport } from '../services/export';
import { getSocketIO } from '../socket/ioRef';

const router = Router();
router.use(authenticate, authorizeRoles(UserRole.TEACHER, UserRole.ADMIN));

async function getTeacherId(req: Request): Promise<string> {
  if (req.user!.teacherId) return req.user!.teacherId;
  if (req.user!.role === UserRole.ADMIN) {
    const first = await prisma.teacher.findFirst();
    if (first) return first.id;
  }
  throw new ForbiddenError('Teacher profile required');
}

// -----------------------------------------------------------------------------
// Teacher Dashboard Overview & Analytics
// -----------------------------------------------------------------------------
router.get('/dashboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const teacherId = req.user!.role === UserRole.ADMIN ? undefined : await getTeacherId(req);

    const [subjects, classes, assignments, quizzes, recentWarnings, attendanceAgg] = await Promise.all([
      prisma.subject.findMany({
        where: teacherId ? { teacherId } : undefined,
        include: { course: { select: { id: true, code: true, name: true } } },
      }),
      prisma.classSession.findMany({
        where: teacherId ? { teacherId } : undefined,
        include: {
          subject: { select: { code: true, name: true } },
          _count: { select: { attendances: true, messages: true, warnings: true } },
        },
        orderBy: { scheduledStart: 'desc' },
        take: 20,
      }),
      prisma.assignment.findMany({
        where: teacherId ? { teacherId } : undefined,
        include: { _count: { select: { submissions: true } }, subject: { select: { name: true, code: true } } },
        orderBy: { dueAt: 'asc' },
        take: 20,
      }),
      prisma.quiz.findMany({
        where: teacherId ? { teacherId } : undefined,
        include: {
          subject: { select: { name: true, code: true } },
          results: { select: { score: true, totalPossible: true, violationCount: true } },
          _count: { select: { questions: true, results: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.warning.findMany({
        where: teacherId
          ? {
              OR: [
                { classSession: { teacherId } },
                { quiz: { teacherId } },
              ],
            }
          : undefined,
        include: { user: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      prisma.attendance.aggregate({
        where: teacherId ? { classSession: { teacherId } } : undefined,
        _avg: { focusPercentage: true, watchPercentage: true, durationSeconds: true },
        _count: { id: true },
      }),
    ]);

    const quizAnalytics = quizzes.map((q) => {
      const avgScore =
        q.results.length > 0
          ? q.results.reduce((a, b) => a + b.score, 0) / q.results.length
          : 0;
      const avgTotal =
        q.results.length > 0
          ? q.results.reduce((a, b) => a + b.totalPossible, 0) / q.results.length
          : 0;
      return {
        id: q.id,
        title: q.title,
        submissions: q.results.length,
        avgScore: Math.round(avgScore * 10) / 10,
        avgTotal: Math.round(avgTotal * 10) / 10,
        violations: q.results.reduce((a, b) => a + b.violationCount, 0),
      };
    });

    res.json({
      subjects,
      classes,
      assignments,
      quizAnalytics,
      recentWarnings,
      kpis: {
        totalClasses: classes.length,
        liveClasses: classes.filter((c) => c.status === ClassStatus.LIVE).length,
        totalAssignments: assignments.length,
        totalQuizzes: quizzes.length,
        attendanceRecords: attendanceAgg._count.id,
        avgFocusPercentage: Math.round((attendanceAgg._avg.focusPercentage ?? 0) * 10) / 10,
        avgWatchPercentage: Math.round((attendanceAgg._avg.watchPercentage ?? 0) * 10) / 10,
        totalWarnings: recentWarnings.length,
      },
    });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Live Classes Management & Controls
// -----------------------------------------------------------------------------
router.post(
  '/classes',
  validate({
    body: z.object({
      title: z.string().trim().min(3).max(160),
      subjectId: z.string().min(1),
      description: z.string().max(1000).optional(),
      scheduledStart: z.string().datetime(),
      scheduledEnd: z.string().datetime(),
      currentVideoUrl: z.string().optional(),
      currentVideoTitle: z.string().optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const teacherId = await getTeacherId(req);
      const roomCode = `ROOM-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      let videoType = 'html5';
      if (req.body.currentVideoUrl) {
        const parsed = parseVideoSource(req.body.currentVideoUrl);
        if (!parsed) throw new AppError('Invalid or unsafe video URL', 400);
        videoType = parsed.type;
      }

      const cls = await prisma.classSession.create({
        data: {
          roomCode,
          title: req.body.title,
          description: req.body.description ?? null,
          subjectId: req.body.subjectId,
          teacherId,
          status: ClassStatus.LIVE,
          scheduledStart: new Date(req.body.scheduledStart),
          scheduledEnd: new Date(req.body.scheduledEnd),
          actualStart: new Date(),
          currentVideoUrl: req.body.currentVideoUrl || null,
          currentVideoTitle: req.body.currentVideoTitle || null,
          currentVideoType: videoType,
        },
        include: { subject: true },
      });

      await notifyCourseStudents({
        courseId: cls.subject.courseId,
        type: NotificationType.SYSTEM,
        title: `Live Class Started: ${cls.title}`,
        body: `Join room ${cls.roomCode} now.`,
        linkUrl: `/student/classroom/${cls.id}`,
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'CLASS_CREATED',
        entityType: 'ClassSession',
        entityId: cls.id,
        details: { roomCode: cls.roomCode, title: cls.title },
        ipAddress: req.ip,
      });

      res.status(201).json({ classSession: cls });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/classes/:classId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cls = await prisma.classSession.findUnique({
      where: { id: req.params.classId },
      include: {
        subject: { include: { course: { select: { id: true, name: true, code: true } } } },
        attendances: {
          include: {
            student: { include: { user: { select: { id: true, fullName: true, email: true } } } },
          },
          orderBy: { joinTime: 'desc' },
        },
        sharedFiles: {
          include: { fileAsset: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } } },
          orderBy: { createdAt: 'desc' },
        },
        warnings: {
          include: { user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
        polls: {
          include: { votes: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!cls) throw new NotFoundError('Class session not found');
    res.json({ classSession: cls });
  } catch (err) {
    next(err);
  }
});

// Update video lecture URL & reset student watch trackers properly (fixes old bug!)
router.post(
  '/classes/:classId/video',
  validate({
    body: z.object({
      videoUrl: z.string().trim().min(5).max(1000),
      videoTitle: z.string().trim().min(1).max(200),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = parseVideoSource(req.body.videoUrl);
      if (!parsed) throw new AppError('Invalid or unsafe video URL (only http/https URLs allowed).', 400);

      const cls = await prisma.classSession.update({
        where: { id: req.params.classId },
        data: {
          currentVideoUrl: parsed.originalUrl,
          currentVideoTitle: req.body.videoTitle,
          currentVideoType: parsed.type,
        },
      });

      // Reset BOTH DB percentages AND watched ranges so old video progress never resurrects
      await prisma.attendance.updateMany({
        where: { classId: cls.id },
        data: {
          watchPercentage: 0,
          watchedSeconds: 0,
          videoTotalSeconds: 0,
          watchedRangesJson: '[]',
          seekCount: 0,
        },
      });

      const io = getSocketIO();
      io?.to(`class:${cls.id}`).emit('class:video-updated', {
        videoUrl: cls.currentVideoUrl,
        videoTitle: cls.currentVideoTitle,
        videoType: cls.currentVideoType,
      });

      res.json({ classSession: cls, parsed });
    } catch (err) {
      next(err);
    }
  }
);

// Update host controls (chat lock, room lock, fullscreen, video enabled, timed availability)
router.patch(
  '/classes/:classId/controls',
  validate({
    body: z.object({
      chatLocked: z.boolean().optional(),
      isRoomLocked: z.boolean().optional(),
      videoEnabled: z.boolean().optional(),
      requireFullscreen: z.boolean().optional(),
      strictProctoring: z.boolean().optional(),
      videoAvailableUntil: z.string().datetime().nullable().optional(),
      status: z.nativeEnum(ClassStatus).optional(),
      activeQuizId: z.string().nullable().optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body;
      const cls = await prisma.classSession.update({
        where: { id: req.params.classId },
        data: {
          ...(body.chatLocked !== undefined ? { chatLocked: body.chatLocked } : {}),
          ...(body.isRoomLocked !== undefined ? { isRoomLocked: body.isRoomLocked } : {}),
          ...(body.videoEnabled !== undefined ? { videoEnabled: body.videoEnabled } : {}),
          ...(body.requireFullscreen !== undefined ? { requireFullscreen: body.requireFullscreen } : {}),
          ...(body.strictProctoring !== undefined ? { strictProctoring: body.strictProctoring } : {}),
          ...(body.videoAvailableUntil !== undefined
            ? { videoAvailableUntil: body.videoAvailableUntil ? new Date(body.videoAvailableUntil) : null }
            : {}),
          ...(body.status !== undefined
            ? {
                status: body.status,
                ...(body.status === ClassStatus.ENDED ? { actualEnd: new Date() } : {}),
              }
            : {}),
          ...(body.activeQuizId !== undefined ? { activeQuizId: body.activeQuizId } : {}),
        },
      });

      const io = getSocketIO();
      io?.to(`class:${cls.id}`).emit('class:controls-updated', {
        chatLocked: cls.chatLocked,
        isRoomLocked: cls.isRoomLocked,
        videoEnabled: cls.videoEnabled,
        requireFullscreen: cls.requireFullscreen,
        strictProctoring: cls.strictProctoring,
        videoAvailableUntil: cls.videoAvailableUntil,
        status: cls.status,
        activeQuizId: cls.activeQuizId,
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'CLASS_CONTROLS_UPDATED',
        entityType: 'ClassSession',
        entityId: cls.id,
        details: body,
        ipAddress: req.ip,
      });

      res.json({ classSession: cls });
    } catch (err) {
      next(err);
    }
  }
);

// Share file inside live classroom (also accepts MP4/WebM lecture upload)
router.post(
  '/classes/:classId/files',
  uploadRateLimiter,
  uploadMiddleware.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) throw new AppError('No file uploaded', 400);
      const isVideoAssign = req.body.assignAsLecture === 'true';
      const asset = await saveUploadedFile({
        file: req.file,
        uploaderId: req.user!.id,
        folder: isVideoAssign ? 'videos' : 'classroom',
        isPrivate: false,
      });

      const shared = await prisma.classSharedFile.create({
        data: {
          classId: req.params.classId,
          fileAssetId: asset.id,
          title: typeof req.body.title === 'string' && req.body.title.trim() ? req.body.title.trim() : asset.originalName,
        },
        include: { fileAsset: true },
      });

      const io = getSocketIO();
      if (isVideoAssign && asset.mimeType.startsWith('video/')) {
        const videoUrl = `/api/v1/files/${asset.id}`;
        await prisma.classSession.update({
          where: { id: req.params.classId },
          data: {
            currentVideoUrl: videoUrl,
            currentVideoTitle: shared.title,
            currentVideoType: 'html5',
          },
        });
        await prisma.attendance.updateMany({
          where: { classId: req.params.classId },
          data: { watchPercentage: 0, watchedSeconds: 0, watchedRangesJson: '[]', seekCount: 0 },
        });
        io?.to(`class:${req.params.classId}`).emit('class:video-updated', {
          videoUrl,
          videoTitle: shared.title,
          videoType: 'html5',
        });
      }

      io?.to(`class:${req.params.classId}`).emit('class:file-shared', shared);
      res.status(201).json({ sharedFile: shared });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Assignments CRUD + Grading
// -----------------------------------------------------------------------------
router.post(
  '/assignments',
  uploadRateLimiter,
  uploadMiddleware.array('files', 5),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        subjectId: z.string().min(1),
        title: z.string().trim().min(3).max(160),
        description: z.string().trim().min(3).max(5000),
        dueAt: z.string().datetime(),
        publishAt: z.string().datetime().optional(),
        maxMarks: z.coerce.number().positive().max(1000).default(100),
        videoUrl: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors);
      }
      const data = parsed.data;
      const teacherId = await getTeacherId(req);

      const assignment = await prisma.assignment.create({
        data: {
          subjectId: data.subjectId,
          teacherId,
          title: data.title,
          description: data.description,
          dueAt: new Date(data.dueAt),
          publishAt: data.publishAt ? new Date(data.publishAt) : new Date(),
          maxMarks: data.maxMarks,
        },
        include: { subject: true },
      });

      const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
      for (const f of uploadedFiles) {
        const asset = await saveUploadedFile({
          file: f,
          uploaderId: req.user!.id,
          folder: 'assignments',
          isPrivate: false,
        });
        await prisma.assignmentAttachment.create({
          data: {
            assignmentId: assignment.id,
            fileAssetId: asset.id,
            resourceType: asset.mimeType === 'application/pdf'
              ? ResourceType.PDF
              : asset.mimeType.startsWith('video/')
                ? ResourceType.VIDEO
                : ResourceType.DOCUMENT,
            title: asset.originalName,
          },
        });
      }

      if (data.videoUrl && data.videoUrl.trim()) {
        if (!isSafeUrl(data.videoUrl)) throw new AppError('Unsafe video URL', 400);
        await prisma.assignmentAttachment.create({
          data: {
            assignmentId: assignment.id,
            resourceType: ResourceType.VIDEO,
            title: 'Reference Video',
            externalUrl: data.videoUrl.trim(),
          },
        });
      }

      await notifyCourseStudents({
        courseId: assignment.subject.courseId,
        type: NotificationType.ASSIGNMENT,
        title: `New Assignment: ${assignment.title}`,
        body: `Due ${assignment.dueAt.toLocaleDateString()}`,
        linkUrl: '/student/assignments',
      });

      res.status(201).json({ assignment });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/assignments', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const teacherId = req.user!.role === UserRole.ADMIN ? undefined : await getTeacherId(req);
    const assignments = await prisma.assignment.findMany({
      where: teacherId ? { teacherId } : undefined,
      include: {
        subject: { select: { id: true, code: true, name: true } },
        attachments: { include: { fileAsset: true } },
        submissions: {
          include: {
            student: { include: { user: { select: { id: true, fullName: true, email: true } } } },
            fileAsset: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ assignments });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/assignments/:id',
  validate({
    body: z.object({
      title: z.string().trim().min(3).max(160).optional(),
      description: z.string().trim().min(3).max(5000).optional(),
      dueAt: z.string().datetime().optional(),
      maxMarks: z.coerce.number().positive().max(1000).optional(),
      isPublished: z.boolean().optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const updated = await prisma.assignment.update({
        where: { id: req.params.id },
        data: {
          ...req.body,
          ...(req.body.dueAt ? { dueAt: new Date(req.body.dueAt) } : {}),
        },
      });
      res.json({ assignment: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/assignments/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.assignment.delete({ where: { id: req.params.id } });
    res.json({ status: 'deleted' });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/submissions/:submissionId/grade',
  validate({
    body: z.object({
      marks: z.coerce.number().min(0).max(1000),
      feedback: z.string().max(3000).optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sub = await prisma.submission.update({
        where: { id: req.params.submissionId },
        data: {
          marks: req.body.marks,
          feedback: req.body.feedback ?? null,
          gradedAt: new Date(),
        },
        include: {
          student: { select: { userId: true } },
          assignment: { select: { title: true, maxMarks: true } },
        },
      });

      await createNotification({
        userId: sub.student.userId,
        type: NotificationType.ASSIGNMENT,
        title: `Assignment Graded: ${sub.assignment.title}`,
        body: `Score: ${sub.marks} / ${sub.assignment.maxMarks}`,
        linkUrl: '/student/assignments',
      });

      res.json({ submission: sub });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Quizzes Builder, Violations & Results
// -----------------------------------------------------------------------------
router.post(
  '/quizzes',
  validate({
    body: z.object({
      subjectId: z.string().min(1),
      title: z.string().trim().min(3).max(160),
      description: z.string().trim().min(3).max(2000),
      timeLimitMinutes: z.coerce.number().int().min(1).max(240).default(15),
      maxViolations: z.coerce.number().int().min(1).max(20).default(3),
      requireFullscreen: z.boolean().default(true),
      preventCopyPaste: z.boolean().default(true),
      isPublished: z.boolean().default(true),
      availableFrom: z.string().datetime().optional(),
      availableUntil: z.string().datetime().optional(),
      questions: z
        .array(
          z.object({
            prompt: z.string().trim().min(3),
            options: z.array(z.string().trim().min(1)).min(2).max(6),
            correctOptionIndex: z.coerce.number().int().min(0),
            points: z.coerce.number().positive().default(10),
          })
        )
        .min(1),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const teacherId = await getTeacherId(req);
      const data = req.body;
      const quiz = await prisma.quiz.create({
        data: {
          subjectId: data.subjectId,
          teacherId,
          title: data.title,
          description: data.description,
          timeLimitMinutes: data.timeLimitMinutes,
          maxViolations: data.maxViolations,
          requireFullscreen: data.requireFullscreen,
          preventCopyPaste: data.preventCopyPaste,
          isPublished: data.isPublished,
          availableFrom: data.availableFrom ? new Date(data.availableFrom) : null,
          availableUntil: data.availableUntil ? new Date(data.availableUntil) : null,
          questions: {
            create: data.questions.map((q: { prompt: string; options: string[]; correctOptionIndex: number; points: number }, idx: number) => ({
              prompt: q.prompt,
              options: q.options,
              correctOptionIndex: q.correctOptionIndex,
              points: q.points,
              orderIndex: idx,
            })),
          },
        },
        include: { questions: true, subject: true },
      });

      if (quiz.isPublished) {
        await notifyCourseStudents({
          courseId: quiz.subject.courseId,
          type: NotificationType.QUIZ,
          title: `New Quiz Published: ${quiz.title}`,
          body: `${quiz.timeLimitMinutes} min limit • Proctored assessment.`,
          linkUrl: `/student/quizzes/${quiz.id}`,
        });
      }

      res.status(201).json({ quiz });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/quizzes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const teacherId = req.user!.role === UserRole.ADMIN ? undefined : await getTeacherId(req);
    const quizzes = await prisma.quiz.findMany({
      where: teacherId ? { teacherId } : undefined,
      include: {
        subject: { select: { code: true, name: true } },
        results: {
          include: {
            student: { include: { user: { select: { fullName: true } } } },
          },
          orderBy: { submittedAt: 'desc' },
        },
        warnings: {
          include: { user: { select: { fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
        _count: { select: { questions: true, results: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ quizzes });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Attendance Export (CSV / PDF)
// -----------------------------------------------------------------------------
router.get('/attendance', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const classId = typeof req.query.classId === 'string' && req.query.classId ? req.query.classId : undefined;
    const teacherId = req.user!.role === UserRole.ADMIN ? undefined : await getTeacherId(req);
    const records = await prisma.attendance.findMany({
      where: {
        ...(classId ? { classId } : {}),
        ...(teacherId ? { classSession: { teacherId } } : {}),
      },
      include: {
        student: { include: { user: { select: { fullName: true, email: true } } } },
        classSession: { select: { id: true, roomCode: true, title: true } },
      },
      orderBy: { joinTime: 'desc' },
      take: 300,
    });
    res.json({ records });
  } catch (err) {
    next(err);
  }
});

router.get('/attendance/export', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const format = typeof req.query.format === 'string' ? req.query.format : 'csv';
    const classId = typeof req.query.classId === 'string' && req.query.classId ? req.query.classId : undefined;
    const teacherId = req.user!.role === UserRole.ADMIN ? undefined : await getTeacherId(req);
    const records = await prisma.attendance.findMany({
      where: {
        ...(classId ? { classId } : {}),
        ...(teacherId ? { classSession: { teacherId } } : {}),
      },
      include: {
        student: { include: { user: { select: { fullName: true } } } },
        classSession: { select: { roomCode: true, title: true } },
      },
      orderBy: { joinTime: 'desc' },
    });

    const headers = ['Room', 'Student', 'Roll Number', 'Join Time', 'Leave Time', 'Duration(s)', 'Focus %', 'Watch %', 'Warnings', 'Quiz Completed'];
    const rows = records.map((r) => [
      r.classSession.roomCode,
      r.student.user.fullName,
      r.student.rollNumber,
      r.joinTime.toISOString(),
      r.leaveTime?.toISOString() ?? 'Active',
      r.durationSeconds,
      r.focusPercentage,
      r.watchPercentage,
      r.warningCount,
      r.quizCompleted ? 'Yes' : 'No',
    ]);

    if (format === 'pdf') {
      const pdf = await buildPdfReport({
        title: 'Class Attendance Report',
        subtitle: `${records.length} student attendance records`,
        headers,
        rows,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="spot_attendance.pdf"');
      res.send(pdf);
      return;
    }

    const csv = buildCsv(headers, rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="spot_attendance.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
