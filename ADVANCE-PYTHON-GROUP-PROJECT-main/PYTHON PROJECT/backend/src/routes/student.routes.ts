import { Router, Request, Response, NextFunction } from 'express';
import { NotificationType, UserRole, ViolationType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uploadMiddleware } from '../middleware/upload';
import { uploadRateLimiter } from '../middleware/rateLimit';
import { AppError, ForbiddenError, NotFoundError } from '../utils/errors';
import { saveUploadedFile } from '../services/storage';
import { computeWatchedSeconds, mergeWatchRanges, WatchRange } from '../services/video';
import { getSocketIO } from '../socket/ioRef';

const router = Router();
router.use(authenticate, authorizeRoles(UserRole.STUDENT));

async function getStudentContext(userId: string) {
  const student = await prisma.student.findUnique({
    where: { userId },
    include: {
      user: { select: { id: true, fullName: true, email: true } },
      course: { select: { id: true, code: true, name: true, department: true } },
      enrollments: { select: { courseId: true } },
    },
  });
  if (!student) throw new ForbiddenError('Student profile not found');
  const courseIds = Array.from(
    new Set([...(student.courseId ? [student.courseId] : []), ...student.enrollments.map((e) => e.courseId)])
  );
  return { student, courseIds };
}

// -----------------------------------------------------------------------------
// Student Dashboard (STRICTLY isolated — zero peer roll numbers or admin info)
// -----------------------------------------------------------------------------
router.get('/dashboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { student, courseIds } = await getStudentContext(req.user!.id);

    const [subjects, classes, assignments, quizResults, attendances] = await Promise.all([
      prisma.subject.findMany({
        where: courseIds.length ? { courseId: { in: courseIds } } : { id: 'none' },
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          teacher: { select: { user: { select: { fullName: true } } } },
        },
      }),
      prisma.classSession.findMany({
        where: courseIds.length ? { subject: { courseId: { in: courseIds } } } : { id: 'none' },
        select: {
          id: true,
          roomCode: true,
          title: true,
          status: true,
          scheduledStart: true,
          scheduledEnd: true,
          currentVideoTitle: true,
          currentVideoType: true,
          subject: { select: { code: true, name: true } },
          teacher: { select: { user: { select: { fullName: true } } } },
        },
        orderBy: { scheduledStart: 'desc' },
        take: 15,
      }),
      prisma.assignment.findMany({
        where: {
          isPublished: true,
          ...(courseIds.length ? { subject: { courseId: { in: courseIds } } } : { id: 'none' }),
        },
        select: {
          id: true,
          title: true,
          dueAt: true,
          maxMarks: true,
          subject: { select: { code: true, name: true } },
          submissions: {
            where: { studentId: student.id },
            select: { id: true, marks: true, submittedAt: true },
          },
        },
        orderBy: { dueAt: 'asc' },
        take: 15,
      }),
      prisma.quizResult.findMany({
        where: { studentId: student.id },
        select: {
          id: true,
          score: true,
          totalPossible: true,
          violationCount: true,
          submittedAt: true,
          quiz: { select: { id: true, title: true, subject: { select: { code: true } } } },
        },
        orderBy: { submittedAt: 'desc' },
        take: 20,
      }),
      prisma.attendance.findMany({
        where: { studentId: student.id },
        select: {
          id: true,
          joinTime: true,
          leaveTime: true,
          durationSeconds: true,
          focusPercentage: true,
          watchPercentage: true,
          warningCount: true,
          quizCompleted: true,
          classSession: { select: { id: true, roomCode: true, title: true } },
        },
        orderBy: { joinTime: 'desc' },
        take: 20,
      }),
    ]);

    const avgFocus =
      attendances.length > 0
        ? Math.round((attendances.reduce((a, b) => a + b.focusPercentage, 0) / attendances.length) * 10) / 10
        : 100;
    const avgWatch =
      attendances.length > 0
        ? Math.round((attendances.reduce((a, b) => a + b.watchPercentage, 0) / attendances.length) * 10) / 10
        : 0;
    const avgQuizPct =
      quizResults.length > 0
        ? Math.round(
            (quizResults.reduce((a, b) => a + (b.totalPossible > 0 ? (b.score / b.totalPossible) * 100 : 0), 0) /
              quizResults.length) *
              10
          ) / 10
        : 0;

    res.json({
      profile: {
        fullName: student.user.fullName,
        email: student.user.email,
        rollNumber: student.rollNumber,
        semester: student.semester,
        course: student.course,
      },
      subjects,
      classes,
      assignments,
      quizResults,
      attendances,
      summary: {
        classesAttended: attendances.length,
        avgFocusPercentage: avgFocus,
        avgWatchPercentage: avgWatch,
        avgQuizPercentage: avgQuizPct,
        pendingAssignments: assignments.filter((a) => a.submissions.length === 0).length,
      },
    });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Classroom Access (NO other students' data exposed!)
// -----------------------------------------------------------------------------
router.get('/classes/:classId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { student } = await getStudentContext(req.user!.id);
    const cls = await prisma.classSession.findUnique({
      where: { id: req.params.classId },
      select: {
        id: true,
        roomCode: true,
        title: true,
        description: true,
        status: true,
        scheduledStart: true,
        scheduledEnd: true,
        currentVideoUrl: true,
        currentVideoTitle: true,
        currentVideoType: true,
        videoEnabled: true,
        videoAvailableUntil: true,
        chatLocked: true,
        isRoomLocked: true,
        requireFullscreen: true,
        activeQuizId: true,
        subject: { select: { id: true, code: true, name: true } },
        teacher: { select: { user: { select: { fullName: true } } } },
        sharedFiles: {
          select: {
            id: true,
            title: true,
            fileAsset: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        polls: {
          where: { isActive: true },
          select: { id: true, question: true, options: true, isActive: true },
        },
      },
    });
    if (!cls) throw new NotFoundError('Class session not found');

    const myAttendance = await prisma.attendance.findUnique({
      where: { classId_studentId: { classId: cls.id, studentId: student.id } },
      select: {
        watchPercentage: true,
        watchedSeconds: true,
        focusPercentage: true,
        tabSwitchCount: true,
        warningCount: true,
        isMuted: true,
      },
    });

    res.json({ classSession: cls, myAttendance });
  } catch (err) {
    next(err);
  }
});

// Record verified watch range heartbeat via REST fallback
router.post(
  '/classes/:classId/video-progress',
  validate({
    body: z.object({
      startSeconds: z.coerce.number().min(0),
      endSeconds: z.coerce.number().min(0),
      totalDuration: z.coerce.number().min(0),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { student } = await getStudentContext(req.user!.id);
      const { startSeconds, endSeconds, totalDuration } = req.body;
      if (endSeconds - startSeconds > 6) {
        // Prevent fabricated jump intervals
        res.json({ ignored: true });
        return;
      }

      const existing = await prisma.attendance.upsert({
        where: { classId_studentId: { classId: req.params.classId, studentId: student.id } },
        update: {},
        create: { classId: req.params.classId, studentId: student.id },
      });

      const currentRanges: WatchRange[] = JSON.parse(existing.watchedRangesJson || '[]');
      const merged = mergeWatchRanges(currentRanges, startSeconds, endSeconds);
      const watchedSeconds = computeWatchedSeconds(merged);
      const dur = totalDuration > 0 ? totalDuration : existing.videoTotalSeconds;
      const pct = dur > 0 ? Math.min(100, Math.round((watchedSeconds / dur) * 1000) / 10) : 0;

      const updated = await prisma.attendance.update({
        where: { id: existing.id },
        data: {
          watchedRangesJson: JSON.stringify(merged),
          watchedSeconds,
          videoTotalSeconds: dur,
          watchPercentage: pct,
        },
      });

      res.json({
        watchPercentage: updated.watchPercentage,
        watchedSeconds: updated.watchedSeconds,
      });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Assignments (View, Submit, Replace before deadline, Feedback)
// -----------------------------------------------------------------------------
router.get('/assignments', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { student, courseIds } = await getStudentContext(req.user!.id);
    const assignments = await prisma.assignment.findMany({
      where: {
        isPublished: true,
        publishAt: { lte: new Date() },
        ...(courseIds.length ? { subject: { courseId: { in: courseIds } } } : { id: 'none' }),
      },
      include: {
        subject: { select: { code: true, name: true } },
        teacher: { select: { user: { select: { fullName: true } } } },
        attachments: {
          include: { fileAsset: { select: { id: true, originalName: true, mimeType: true } } },
        },
        submissions: {
          where: { studentId: student.id },
          include: { fileAsset: { select: { id: true, originalName: true, mimeType: true } } },
        },
      },
      orderBy: { dueAt: 'asc' },
    });
    res.json({ assignments });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/assignments/:assignmentId/submit',
  uploadRateLimiter,
  uploadMiddleware.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { student } = await getStudentContext(req.user!.id);
      const assignment = await prisma.assignment.findUnique({ where: { id: req.params.assignmentId } });
      if (!assignment) throw new NotFoundError('Assignment not found');

      if (new Date() > assignment.dueAt) {
        throw new AppError('The submission deadline has passed.', 400, 'DEADLINE_PASSED');
      }

      let fileAssetId: string | undefined;
      if (req.file) {
        const asset = await saveUploadedFile({
          file: req.file,
          uploaderId: req.user!.id,
          folder: 'submissions',
          isPrivate: true,
        });
        fileAssetId = asset.id;
      }

      const textContent = typeof req.body.textContent === 'string' ? req.body.textContent.trim().slice(0, 5000) : undefined;
      if (!fileAssetId && !textContent) {
        throw new AppError('Please attach a file or enter submission notes.', 400);
      }

      const submission = await prisma.submission.upsert({
        where: { assignmentId_studentId: { assignmentId: assignment.id, studentId: student.id } },
        update: {
          ...(fileAssetId ? { fileAssetId } : {}),
          ...(textContent !== undefined ? { textContent } : {}),
          submittedAt: new Date(),
        },
        create: {
          assignmentId: assignment.id,
          studentId: student.id,
          fileAssetId: fileAssetId ?? null,
          textContent: textContent ?? null,
        },
        include: { fileAsset: { select: { id: true, originalName: true } } },
      });

      res.json({ submission });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Secure Proctored Quiz Runner
// -----------------------------------------------------------------------------
router.get('/quizzes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { student, courseIds } = await getStudentContext(req.user!.id);
    const quizzes = await prisma.quiz.findMany({
      where: {
        isPublished: true,
        ...(courseIds.length ? { subject: { courseId: { in: courseIds } } } : { id: 'none' }),
      },
      select: {
        id: true,
        title: true,
        description: true,
        timeLimitMinutes: true,
        maxViolations: true,
        requireFullscreen: true,
        preventCopyPaste: true,
        availableFrom: true,
        availableUntil: true,
        subject: { select: { code: true, name: true } },
        _count: { select: { questions: true } },
        results: {
          where: { studentId: student.id },
          select: { id: true, score: true, totalPossible: true, violationCount: true, autoSubmitted: true, submittedAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ quizzes });
  } catch (err) {
    next(err);
  }
});

router.get('/quizzes/:quizId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { student } = await getStudentContext(req.user!.id);
    const quiz = await prisma.quiz.findUnique({
      where: { id: req.params.quizId },
      include: {
        questions: {
          orderBy: { orderIndex: 'asc' },
          // NEVER expose correctOptionIndex to students!
          select: { id: true, prompt: true, options: true, points: true, orderIndex: true },
        },
        subject: { select: { code: true, name: true } },
      },
    });
    if (!quiz || !quiz.isPublished) throw new NotFoundError('Quiz not found or unavailable');

    const now = new Date();
    if (quiz.availableFrom && now < quiz.availableFrom) {
      throw new ForbiddenError(`Quiz opens at ${quiz.availableFrom.toISOString()}`);
    }
    if (quiz.availableUntil && now > quiz.availableUntil) {
      throw new ForbiddenError('Quiz availability window has expired');
    }

    const existingResult = await prisma.quizResult.findUnique({
      where: { quizId_studentId: { quizId: quiz.id, studentId: student.id } },
    });
    if (existingResult?.submittedAt) {
      res.json({ alreadySubmitted: true, result: existingResult, quiz: { id: quiz.id, title: quiz.title } });
      return;
    }

    // Create/fetch server-authoritative attempt start time
    const attempt =
      existingResult ??
      (await prisma.quizResult.create({
        data: {
          quizId: quiz.id,
          studentId: student.id,
          answersJson: '{}',
          startedAt: now,
        },
      }));

    res.json({
      alreadySubmitted: false,
      attemptId: attempt.id,
      startedAt: attempt.startedAt,
      violationCount: attempt.violationCount,
      quiz,
    });
  } catch (err) {
    next(err);
  }
});

// Server-side proctoring violation logger (cannot be spoofed by client on submit)
router.post(
  '/quizzes/:quizId/violation',
  validate({
    body: z.object({
      violationType: z.nativeEnum(ViolationType),
      details: z.string().trim().min(1).max(500),
      durationSeconds: z.coerce.number().min(0).max(3600).default(0),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { student } = await getStudentContext(req.user!.id);
      const quiz = await prisma.quiz.findUnique({
        where: { id: req.params.quizId },
        include: { teacher: { select: { userId: true } } },
      });
      if (!quiz) throw new NotFoundError('Quiz not found');

      const attempt = await prisma.quizResult.upsert({
        where: { quizId_studentId: { quizId: quiz.id, studentId: student.id } },
        update: { violationCount: { increment: 1 } },
        create: {
          quizId: quiz.id,
          studentId: student.id,
          answersJson: '{}',
          violationCount: 1,
        },
      });

      const severity =
        req.body.violationType === ViolationType.DEVTOOLS_OPEN || attempt.violationCount >= quiz.maxViolations
          ? 'CRITICAL'
          : req.body.violationType === ViolationType.TAB_SWITCH || req.body.violationType === ViolationType.FULLSCREEN_EXIT
            ? 'HIGH'
            : 'MEDIUM';

      const warning = await prisma.warning.create({
        data: {
          userId: req.user!.id,
          quizId: quiz.id,
          quizResultId: attempt.id,
          violationType: req.body.violationType,
          severity,
          details: req.body.details,
          durationSeconds: req.body.durationSeconds,
        },
      });

      // Real-time alert to teacher
      const io = getSocketIO();
      io?.to(`user:${quiz.teacher.userId}`).emit('quiz:violation', {
        warningId: warning.id,
        quizId: quiz.id,
        quizTitle: quiz.title,
        studentName: student.user.fullName,
        violationType: warning.violationType,
        severity: warning.severity,
        details: warning.details,
        durationSeconds: warning.durationSeconds,
        totalViolations: attempt.violationCount,
        timestamp: warning.createdAt,
      });

      // Also persist notification when reaching threshold
      if (attempt.violationCount >= quiz.maxViolations) {
        await prisma.notification.create({
          data: {
            userId: quiz.teacher.userId,
            type: NotificationType.WARNING,
            title: `Quiz Violation Limit Reached`,
            body: `${student.user.fullName} reached ${attempt.violationCount}/${quiz.maxViolations} violations on "${quiz.title}".`,
            linkUrl: '/teacher/quizzes',
          },
        });
      }

      res.json({
        violationCount: attempt.violationCount,
        maxViolations: quiz.maxViolations,
        shouldAutoSubmit: attempt.violationCount >= quiz.maxViolations,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/quizzes/:quizId/submit',
  validate({
    body: z.object({
      answers: z.record(z.string(), z.coerce.number().int().min(0)),
      autoSubmitted: z.boolean().default(false),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { student } = await getStudentContext(req.user!.id);
      const quiz = await prisma.quiz.findUnique({
        where: { id: req.params.quizId },
        include: { questions: true, teacher: { select: { userId: true } } },
      });
      if (!quiz) throw new NotFoundError('Quiz not found');

      const existing = await prisma.quizResult.findUnique({
        where: { quizId_studentId: { quizId: quiz.id, studentId: student.id } },
      });
      if (existing?.submittedAt) {
        throw new AppError('You have already submitted this quiz.', 409, 'ALREADY_SUBMITTED');
      }

      let score = 0;
      let totalPossible = 0;
      for (const q of quiz.questions) {
        totalPossible += q.points;
        const picked = req.body.answers[q.id];
        if (picked !== undefined && picked === q.correctOptionIndex) {
          score += q.points;
        }
      }

      const now = new Date();
      const startedAt = existing?.startedAt ?? now;
      const timeTakenSeconds = Math.max(0, Math.round((now.getTime() - startedAt.getTime()) / 1000));

      const result = await prisma.quizResult.upsert({
        where: { quizId_studentId: { quizId: quiz.id, studentId: student.id } },
        update: {
          answersJson: JSON.stringify(req.body.answers),
          score,
          totalPossible,
          autoSubmitted: req.body.autoSubmitted,
          submittedAt: now,
          timeTakenSeconds,
        },
        create: {
          quizId: quiz.id,
          studentId: student.id,
          answersJson: JSON.stringify(req.body.answers),
          score,
          totalPossible,
          autoSubmitted: req.body.autoSubmitted,
          startedAt,
          submittedAt: now,
          timeTakenSeconds,
        },
      });

      // Mark quizCompleted on any attendance records in the same subject
      await prisma.attendance.updateMany({
        where: {
          studentId: student.id,
          classSession: { subjectId: quiz.subjectId },
        },
        data: { quizCompleted: true },
      });

      const io = getSocketIO();
      io?.to(`user:${quiz.teacher.userId}`).emit('quiz:submitted', {
        quizId: quiz.id,
        studentName: student.user.fullName,
        score,
        totalPossible,
        violations: result.violationCount,
        autoSubmitted: result.autoSubmitted,
      });

      res.json({ result });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/attendance', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { student } = await getStudentContext(req.user!.id);
    const records = await prisma.attendance.findMany({
      where: { studentId: student.id },
      include: {
        classSession: {
          select: {
            id: true,
            roomCode: true,
            title: true,
            scheduledStart: true,
            subject: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: { joinTime: 'desc' },
    });
    res.json({ records });
  } catch (err) {
    next(err);
  }
});

export default router;
