import { Router, Request, Response, NextFunction } from 'express';
import { AccountStatus, NotificationType, UserRole } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { hashPassword } from '../utils/crypto';
import { recordAuditLog } from '../utils/audit';
import { NotFoundError, AppError } from '../utils/errors';
import { buildCsv, buildPdfReport } from '../services/export';
import { createNotification } from '../services/notifications';

const router = Router();
router.use(authenticate, authorizeRoles(UserRole.ADMIN));

// -----------------------------------------------------------------------------
// Admin Dashboard Analytics
// -----------------------------------------------------------------------------
router.get('/analytics', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [
      totalUsers,
      totalStudents,
      totalTeachers,
      pendingTeachers,
      totalCourses,
      totalSubjects,
      liveClasses,
      totalQuizzes,
      totalAssignments,
      totalWarnings,
      recentAudit,
      attendanceAgg,
      quizAgg,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.student.count(),
      prisma.teacher.count({ where: { verificationStatus: AccountStatus.ACTIVE } }),
      prisma.teacher.count({ where: { verificationStatus: AccountStatus.PENDING_VERIFICATION } }),
      prisma.course.count(),
      prisma.subject.count(),
      prisma.classSession.count({ where: { status: 'LIVE' } }),
      prisma.quiz.count(),
      prisma.assignment.count(),
      prisma.warning.count(),
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: { actor: { select: { fullName: true, role: true, email: true } } },
      }),
      prisma.attendance.aggregate({ _avg: { focusPercentage: true, watchPercentage: true } }),
      prisma.quizResult.aggregate({ _avg: { score: true, totalPossible: true } }),
    ]);

    const warningsByType = await prisma.warning.groupBy({
      by: ['violationType'],
      _count: { id: true },
    });

    res.json({
      stats: {
        totalUsers,
        totalStudents,
        totalTeachers,
        pendingTeachers,
        totalCourses,
        totalSubjects,
        liveClasses,
        totalQuizzes,
        totalAssignments,
        totalWarnings,
        avgFocusPercentage: Math.round((attendanceAgg._avg.focusPercentage ?? 0) * 10) / 10,
        avgWatchPercentage: Math.round((attendanceAgg._avg.watchPercentage ?? 0) * 10) / 10,
        avgQuizScore: Math.round((quizAgg._avg.score ?? 0) * 10) / 10,
      },
      warningsByType: warningsByType.map((w) => ({
        type: w.violationType,
        count: w._count.id,
      })),
      recentAudit,
    });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Teacher Verification Queue
// -----------------------------------------------------------------------------
router.get('/teachers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = typeof req.query.status === 'string' ? (req.query.status as AccountStatus) : undefined;
    const teachers = await prisma.teacher.findMany({
      where: status ? { verificationStatus: status } : undefined,
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phoneNumber: true, status: true, createdAt: true },
        },
        verificationDocuments: {
          include: {
            fileAsset: {
              select: { id: true, originalName: true, mimeType: true, sizeBytes: true, scanStatus: true },
            },
          },
        },
        subjects: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ teachers });
  } catch (err) {
    next(err);
  }
});

router.post('/teachers/:teacherId/approve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const teacher = await prisma.teacher.findUnique({
      where: { id: req.params.teacherId },
      include: { user: true },
    });
    if (!teacher) throw new NotFoundError('Teacher not found');

    await prisma.$transaction([
      prisma.teacher.update({
        where: { id: teacher.id },
        data: {
          verificationStatus: AccountStatus.ACTIVE,
          rejectionReason: null,
          verifiedAt: new Date(),
          verifiedById: req.user!.id,
        },
      }),
      prisma.user.update({
        where: { id: teacher.userId },
        data: { status: AccountStatus.ACTIVE },
      }),
      prisma.verificationDocument.updateMany({
        where: { teacherId: teacher.id },
        data: { reviewedAt: new Date(), reviewNote: 'Approved by administrator' },
      }),
    ]);

    await createNotification({
      userId: teacher.userId,
      type: NotificationType.SYSTEM,
      title: 'Teacher Account Approved',
      body: 'Your verification documents were approved. You can now access the Teacher Command Center.',
      linkUrl: '/teacher',
    });

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'TEACHER_APPROVED',
      entityType: 'Teacher',
      entityId: teacher.id,
      details: { email: teacher.user.email, employeeId: teacher.employeeId },
      ipAddress: req.ip,
    });

    res.json({ status: 'approved', teacherId: teacher.id });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/teachers/:teacherId/reject',
  validate({ body: z.object({ reason: z.string().trim().min(3).max(500) }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const teacher = await prisma.teacher.findUnique({
        where: { id: req.params.teacherId },
        include: { user: true },
      });
      if (!teacher) throw new NotFoundError('Teacher not found');

      await prisma.$transaction([
        prisma.teacher.update({
          where: { id: teacher.id },
          data: {
            verificationStatus: AccountStatus.REJECTED,
            rejectionReason: req.body.reason,
            verifiedById: req.user!.id,
          },
        }),
        prisma.user.update({
          where: { id: teacher.userId },
          data: { status: AccountStatus.REJECTED },
        }),
        prisma.refreshToken.updateMany({
          where: { userId: teacher.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'TEACHER_REJECTED',
        entityType: 'Teacher',
        entityId: teacher.id,
        details: { email: teacher.user.email, reason: req.body.reason },
        ipAddress: req.ip,
      });

      res.json({ status: 'rejected', teacherId: teacher.id });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// User Management (Students, Teachers, Admins)
// -----------------------------------------------------------------------------
router.get('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const role = typeof req.query.role === 'string' && req.query.role !== 'ALL' ? (req.query.role as UserRole) : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const users = await prisma.user.findMany({
      where: {
        ...(role ? { role } : {}),
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        role: true,
        status: true,
        permissions: true,
        lastLoginAt: true,
        createdAt: true,
        studentProfile: { select: { id: true, rollNumber: true, semester: true, course: { select: { id: true, name: true, code: true } } } },
        teacherProfile: { select: { id: true, employeeId: true, department: true, verificationStatus: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ users });
  } catch (err) {
    next(err);
  }
});

// Create student account by Admin
router.post(
  '/users/student',
  validate({
    body: z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      rollNumber: z.string().trim().min(3).max(50),
      password: z.string().min(8).max(128),
      courseId: z.string().optional(),
      semester: z.coerce.number().int().min(1).max(12).default(1),
      phoneNumber: z.string().optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = req.body;
      const passwordHash = await hashPassword(data.password);
      const user = await prisma.user.create({
        data: {
          email: data.email.toLowerCase(),
          fullName: data.fullName,
          phoneNumber: data.phoneNumber ?? null,
          passwordHash,
          role: UserRole.STUDENT,
          status: AccountStatus.ACTIVE,
          studentProfile: {
            create: {
              rollNumber: data.rollNumber.toUpperCase(),
              courseId: data.courseId || null,
              semester: data.semester,
            },
          },
        },
        include: { studentProfile: true },
      });

      if (data.courseId && user.studentProfile) {
        await prisma.enrollment.create({
          data: { studentId: user.studentProfile.id, courseId: data.courseId },
        });
      }

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'STUDENT_CREATED',
        entityType: 'User',
        entityId: user.id,
        details: { rollNumber: data.rollNumber.toUpperCase() },
        ipAddress: req.ip,
      });

      res.status(201).json({
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          studentProfile: user.studentProfile,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/users/:userId/status',
  validate({ body: z.object({ status: z.nativeEnum(AccountStatus) }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.params.userId === req.user!.id && req.body.status === AccountStatus.SUSPENDED) {
        throw new AppError('You cannot suspend your own administrator account.', 400);
      }
      const user = await prisma.user.update({
        where: { id: req.params.userId },
        data: { status: req.body.status },
        select: { id: true, email: true, status: true, role: true },
      });
      if (req.body.status !== AccountStatus.ACTIVE) {
        await prisma.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'USER_STATUS_CHANGED',
        entityType: 'User',
        entityId: user.id,
        details: { newStatus: req.body.status },
        ipAddress: req.ip,
      });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/users/:userId/permissions',
  validate({ body: z.object({ permissions: z.array(z.string().trim().min(1).max(60)).max(30) }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await prisma.user.update({
        where: { id: req.params.userId },
        data: { permissions: req.body.permissions },
        select: { id: true, email: true, permissions: true },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'USER_PERMISSIONS_UPDATED',
        entityType: 'User',
        entityId: user.id,
        details: { permissions: req.body.permissions },
        ipAddress: req.ip,
      });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/users/:userId/reset-password',
  validate({ body: z.object({ newPassword: z.string().min(8).max(128) }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const passwordHash = await hashPassword(req.body.newPassword);
      await prisma.$transaction([
        prisma.user.update({
          where: { id: req.params.userId },
          data: { passwordHash },
        }),
        prisma.refreshToken.updateMany({
          where: { userId: req.params.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'PASSWORD_RESET_BY_ADMIN',
        entityType: 'User',
        entityId: req.params.userId,
        ipAddress: req.ip,
      });
      res.json({ status: 'password_reset' });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/users/:userId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.params.userId === req.user!.id) {
      throw new AppError('You cannot delete your own administrator account.', 400);
    }
    await prisma.user.delete({ where: { id: req.params.userId } });
    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'USER_DELETED',
      entityType: 'User',
      entityId: req.params.userId,
      ipAddress: req.ip,
    });
    res.json({ status: 'deleted' });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Courses, Subjects, Classes & Assignments of Teachers
// -----------------------------------------------------------------------------
router.get('/courses', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const courses = await prisma.course.findMany({
      include: {
        subjects: {
          include: {
            teacher: { include: { user: { select: { fullName: true, email: true } } } },
            classes: { orderBy: { scheduledStart: 'desc' }, take: 5 },
          },
        },
        _count: { select: { enrollments: true, students: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ courses });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/courses',
  validate({
    body: z.object({
      code: z.string().trim().min(2).max(30),
      name: z.string().trim().min(3).max(120),
      department: z.string().trim().min(2).max(100),
      description: z.string().max(1000).optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const course = await prisma.course.create({
        data: { ...req.body, code: req.body.code.toUpperCase() },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'COURSE_CREATED',
        entityType: 'Course',
        entityId: course.id,
        details: { code: course.code, name: course.name },
        ipAddress: req.ip,
      });
      res.status(201).json({ course });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subjects',
  validate({
    body: z.object({
      code: z.string().trim().min(2).max(30),
      name: z.string().trim().min(3).max(120),
      courseId: z.string().min(1),
      teacherId: z.string().optional(),
      description: z.string().max(1000).optional(),
    }),
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subject = await prisma.subject.create({
        data: {
          code: req.body.code.toUpperCase(),
          name: req.body.name,
          courseId: req.body.courseId,
          teacherId: req.body.teacherId || null,
          description: req.body.description ?? null,
        },
        include: { teacher: { include: { user: { select: { fullName: true } } } } },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'SUBJECT_CREATED',
        entityType: 'Subject',
        entityId: subject.id,
        details: { code: subject.code, teacherId: subject.teacherId },
        ipAddress: req.ip,
      });
      res.status(201).json({ subject });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/subjects/:subjectId/assign-teacher',
  validate({ body: z.object({ teacherId: z.string().nullable() }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subject = await prisma.subject.update({
        where: { id: req.params.subjectId },
        data: { teacherId: req.body.teacherId },
        include: { teacher: { include: { user: { select: { fullName: true } } } } },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'TEACHER_ASSIGNED_TO_SUBJECT',
        entityType: 'Subject',
        entityId: subject.id,
        details: { teacherId: req.body.teacherId },
        ipAddress: req.ip,
      });
      res.json({ subject });
    } catch (err) {
      next(err);
    }
  }
);

// Manage quizzes globally
router.get('/quizzes', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const quizzes = await prisma.quiz.findMany({
      include: {
        subject: { select: { code: true, name: true } },
        teacher: { include: { user: { select: { fullName: true } } } },
        _count: { select: { questions: true, results: true, warnings: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ quizzes });
  } catch (err) {
    next(err);
  }
});

router.delete('/quizzes/:quizId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.quiz.delete({ where: { id: req.params.quizId } });
    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'QUIZ_DELETED_BY_ADMIN',
      entityType: 'Quiz',
      entityId: req.params.quizId,
      ipAddress: req.ip,
    });
    res.json({ status: 'deleted' });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Audit Logs & Reports Export (CSV / PDF)
// -----------------------------------------------------------------------------
router.get('/audit-logs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const action = typeof req.query.action === 'string' && req.query.action ? req.query.action : undefined;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
    const logs = await prisma.auditLog.findMany({
      where: action ? { action: { contains: action, mode: 'insensitive' } } : undefined,
      include: { actor: { select: { fullName: true, email: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/export', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const type = typeof req.query.type === 'string' ? req.query.type : 'attendance';
    const format = typeof req.query.format === 'string' ? req.query.format : 'csv';

    let title = 'Attendance Report';
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];

    if (type === 'audit') {
      title = 'Security Audit Log Report';
      const logs = await prisma.auditLog.findMany({
        include: { actor: { select: { fullName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      headers = ['Timestamp', 'Actor', 'Role', 'Action', 'Entity', 'IP Address'];
      rows = logs.map((l) => [
        l.createdAt.toISOString(),
        l.actor?.fullName ?? 'System',
        l.actorRole ?? '-',
        l.action,
        `${l.entityType}:${l.entityId ?? '-'}`,
        l.ipAddress ?? '-',
      ]);
    } else if (type === 'warnings') {
      title = 'Proctoring & Moderation Violations Report';
      const warnings = await prisma.warning.findMany({
        include: { user: { select: { fullName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      headers = ['Timestamp', 'User', 'Email', 'Violation', 'Severity', 'Duration(s)', 'Details'];
      rows = warnings.map((w) => [
        w.createdAt.toISOString(),
        w.user.fullName,
        w.user.email,
        w.violationType,
        w.severity,
        w.durationSeconds,
        w.details,
      ]);
    } else {
      const records = await prisma.attendance.findMany({
        include: {
          student: { include: { user: { select: { fullName: true } } } },
          classSession: { select: { roomCode: true, title: true } },
        },
        orderBy: { joinTime: 'desc' },
        take: 500,
      });
      headers = ['Room', 'Student', 'Roll Number', 'Join Time', 'Duration(s)', 'Focus %', 'Watch %', 'Tab Switches', 'Warnings', 'Quiz Done'];
      rows = records.map((r) => [
        r.classSession.roomCode,
        r.student.user.fullName,
        r.student.rollNumber,
        r.joinTime.toISOString(),
        r.durationSeconds,
        r.focusPercentage,
        r.watchPercentage,
        r.tabSwitchCount,
        r.warningCount,
        r.quizCompleted ? 'Yes' : 'No',
      ]);
    }

    if (format === 'pdf') {
      const pdf = await buildPdfReport({
        title,
        subtitle: `SPOT LMS Administrative Export (${rows.length} rows)`,
        headers,
        rows,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="spot_${type}_report.pdf"`);
      res.send(pdf);
      return;
    }

    const csv = buildCsv(headers, rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="spot_${type}_report.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
