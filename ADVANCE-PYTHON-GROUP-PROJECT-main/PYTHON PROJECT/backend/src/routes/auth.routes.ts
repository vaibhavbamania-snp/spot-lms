import { Router, Request, Response, NextFunction } from 'express';
import { AccountStatus, NotificationType, UserRole, VerificationDocType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { authenticate } from '../middleware/auth';
import { authRateLimiter, uploadRateLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { documentUploadMiddleware } from '../middleware/upload';
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  sha256,
} from '../utils/crypto';
import { AppError, ConflictError, ForbiddenError, UnauthorizedError } from '../utils/errors';
import { recordAuditLog } from '../utils/audit';
import { saveUploadedFile } from '../services/storage';
import { createNotification } from '../services/notifications';

const router = Router();

const cookieBaseOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: env.COOKIE_SAME_SITE,
  path: '/',
};

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie('spot_access_token', accessToken, {
    ...cookieBaseOptions,
    maxAge: 15 * 60 * 1000,
  });
  res.cookie('spot_refresh_token', refreshToken, {
    ...cookieBaseOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearAuthCookies(res: Response) {
  res.clearCookie('spot_access_token', cookieBaseOptions);
  res.clearCookie('spot_refresh_token', cookieBaseOptions);
}

async function createSessionAndTokens(user: {
  id: string;
  email: string;
  role: UserRole;
}, req: Request) {
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      userAgent: req.headers['user-agent']?.slice(0, 250) ?? null,
      ipAddress: req.ip ?? null,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    sessionId: session.id,
  });

  const refresh = signRefreshToken({
    sub: user.id,
    sessionId: session.id,
  });

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      sessionId: session.id,
      tokenHash: sha256(refresh.token),
      expiresAt: refresh.expiresAt,
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return { accessToken, refreshToken: refresh.token };
}

// -----------------------------------------------------------------------------
// Student Login (University Roll Number + Email + Password)
// -----------------------------------------------------------------------------
const studentLoginSchema = z.object({
  rollNumber: z.string().trim().min(3).max(60),
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(128),
});

router.post(
  '/login/student',
  authRateLimiter,
  validate({ body: studentLoginSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rollNumber, email, password } = req.body as z.infer<typeof studentLoginSchema>;
      const student = await prisma.student.findUnique({
        where: { rollNumber: rollNumber.toUpperCase() },
        include: {
          user: true,
          course: { select: { id: true, code: true, name: true } },
        },
      });

      if (!student || student.user.email.toLowerCase() !== email.toLowerCase() || student.user.role !== UserRole.STUDENT) {
        throw new UnauthorizedError('Invalid University Roll Number, Email, or Password.');
      }

      const valid = await verifyPassword(password, student.user.passwordHash);
      if (!valid) {
        throw new UnauthorizedError('Invalid University Roll Number, Email, or Password.');
      }

      if (student.user.status === AccountStatus.SUSPENDED) {
        throw new ForbiddenError('Your student account is suspended. Please contact your administrator.');
      }

      const tokens = await createSessionAndTokens(student.user, req);
      setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

      await recordAuditLog({
        actorId: student.user.id,
        actorRole: student.user.role,
        action: 'STUDENT_LOGIN',
        entityType: 'User',
        entityId: student.user.id,
        ipAddress: req.ip,
      });

      res.json({
        accessToken: tokens.accessToken,
        user: {
          id: student.user.id,
          email: student.user.email,
          fullName: student.user.fullName,
          role: student.user.role,
          status: student.user.status,
          studentId: student.id,
          rollNumber: student.rollNumber,
          course: student.course,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Teacher / Admin Login (Email + Password)
// -----------------------------------------------------------------------------
const staffLoginSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(128),
  role: z.enum(['TEACHER', 'ADMIN']).optional(),
});

router.post(
  '/login',
  authRateLimiter,
  validate({ body: staffLoginSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password, role } = req.body as z.infer<typeof staffLoginSchema>;
      const user = await prisma.user.findUnique({
        where: { email: email.toLowerCase() },
        include: {
          teacherProfile: true,
          adminProfile: true,
          studentProfile: { include: { course: { select: { id: true, code: true, name: true } } } },
        },
      });

      if (!user) {
        throw new UnauthorizedError('Invalid email or password.');
      }
      if (role && user.role !== role) {
        throw new UnauthorizedError('Invalid credentials for the selected role.');
      }
      if (user.role === UserRole.STUDENT) {
        throw new ForbiddenError('Students must sign in with University Roll Number, Email, and Password.');
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedError('Invalid email or password.');
      }

      if (user.status === AccountStatus.SUSPENDED) {
        throw new ForbiddenError('Your account has been suspended.');
      }
      if (user.status === AccountStatus.REJECTED) {
        throw new ForbiddenError(
          user.teacherProfile?.rejectionReason
            ? `Your teacher registration was rejected: ${user.teacherProfile.rejectionReason}`
            : 'Your teacher registration was rejected and cannot access the platform.'
        );
      }
      if (
        user.role === UserRole.TEACHER &&
        (user.status === AccountStatus.PENDING_VERIFICATION ||
          user.teacherProfile?.verificationStatus !== AccountStatus.ACTIVE)
      ) {
        throw new ForbiddenError('Your teacher account is pending administrator verification.');
      }

      const tokens = await createSessionAndTokens(user, req);
      setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

      await recordAuditLog({
        actorId: user.id,
        actorRole: user.role,
        action: `${user.role}_LOGIN`,
        entityType: 'User',
        entityId: user.id,
        ipAddress: req.ip,
      });

      res.json({
        accessToken: tokens.accessToken,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          status: user.status,
          permissions: user.permissions,
          teacherId: user.teacherProfile?.id,
          employeeId: user.teacherProfile?.employeeId,
          department: user.teacherProfile?.department,
          adminId: user.adminProfile?.id,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Teacher Registration with Verification Document Uploads
// -----------------------------------------------------------------------------
const teacherRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  officialEmail: z.string().trim().email().max(120),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
  employeeId: z.string().trim().min(3).max(50),
  department: z.string().trim().min(2).max(100),
  phoneNumber: z.string().trim().min(7).max(25),
});

router.post(
  '/register/teacher',
  authRateLimiter,
  uploadRateLimiter,
  documentUploadMiddleware.fields([
    { name: 'governmentId', maxCount: 1 },
    { name: 'facultyId', maxCount: 1 },
    { name: 'appointmentLetter', maxCount: 1 },
  ]),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = teacherRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, 'VALIDATION_ERROR', parsed.error.flatten().fieldErrors);
      }
      const data = parsed.data;
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;

      const govFile = files?.governmentId?.[0];
      const facFile = files?.facultyId?.[0];
      const apptFile = files?.appointmentLetter?.[0];

      if (!govFile || !facFile || !apptFile) {
        throw new AppError(
          'All three verification documents are required: Government ID, Faculty ID, and Appointment Letter.',
          400,
          'MISSING_DOCUMENTS'
        );
      }

      const existingEmail = await prisma.user.findUnique({ where: { email: data.officialEmail.toLowerCase() } });
      if (existingEmail) {
        throw new ConflictError('An account with this official email already exists.');
      }
      const existingEmp = await prisma.teacher.findUnique({ where: { employeeId: data.employeeId.toUpperCase() } });
      if (existingEmp) {
        throw new ConflictError('A teacher with this Employee ID is already registered.');
      }

      const passwordHash = await hashPassword(data.password);

      // Create user + pending teacher profile first
      const created = await prisma.user.create({
        data: {
          email: data.officialEmail.toLowerCase(),
          passwordHash,
          fullName: data.fullName,
          phoneNumber: data.phoneNumber,
          role: UserRole.TEACHER,
          status: AccountStatus.PENDING_VERIFICATION,
          permissions: ['CLASS_HOST', 'QUIZ_MANAGE', 'ASSIGNMENT_MANAGE', 'ATTENDANCE_EXPORT'],
          teacherProfile: {
            create: {
              employeeId: data.employeeId.toUpperCase(),
              department: data.department,
              verificationStatus: AccountStatus.PENDING_VERIFICATION,
            },
          },
        },
        include: { teacherProfile: true },
      });

      const docUploads: Array<{ type: VerificationDocType; file: Express.Multer.File }> = [
        { type: VerificationDocType.GOVERNMENT_ID, file: govFile },
        { type: VerificationDocType.FACULTY_ID, file: facFile },
        { type: VerificationDocType.APPOINTMENT_LETTER, file: apptFile },
      ];

      for (const item of docUploads) {
        const asset = await saveUploadedFile({
          file: item.file,
          uploaderId: created.id,
          folder: 'verification',
          isPrivate: true,
        });
        await prisma.verificationDocument.create({
          data: {
            teacherId: created.teacherProfile!.id,
            docType: item.type,
            fileAssetId: asset.id,
          },
        });
      }

      await recordAuditLog({
        actorId: created.id,
        actorRole: UserRole.TEACHER,
        action: 'TEACHER_REGISTERED_PENDING',
        entityType: 'Teacher',
        entityId: created.teacherProfile!.id,
        details: { employeeId: created.teacherProfile!.employeeId, department: data.department },
        ipAddress: req.ip,
      });

      // Notify all admins
      const admins = await prisma.user.findMany({ where: { role: UserRole.ADMIN }, select: { id: true } });
      for (const admin of admins) {
        await createNotification({
          userId: admin.id,
          type: NotificationType.SYSTEM,
          title: 'New Teacher Verification Request',
          body: `${data.fullName} (${data.employeeId.toUpperCase()}, ${data.department}) submitted documents for review.`,
          linkUrl: '/admin/teachers',
        });
      }

      res.status(201).json({
        message: 'Registration submitted successfully. Your account is pending administrator verification.',
        status: AccountStatus.PENDING_VERIFICATION,
        teacherId: created.teacherProfile!.id,
      });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Refresh Token Rotation
// -----------------------------------------------------------------------------
router.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawToken = (req.cookies?.spot_refresh_token as string | undefined) || req.body?.refreshToken;
    if (!rawToken) {
      throw new UnauthorizedError('Missing refresh token');
    }

    const payload = verifyRefreshToken(rawToken);
    const tokenHash = sha256(rawToken);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
      clearAuthCookies(res);
      throw new UnauthorizedError('Refresh token expired or revoked');
    }

    if (stored.user.status !== AccountStatus.ACTIVE) {
      clearAuthCookies(res);
      throw new ForbiddenError('Account is no longer active');
    }

    // Rotate token
    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const newAccess = signAccessToken({
      sub: stored.user.id,
      email: stored.user.email,
      role: stored.user.role,
      sessionId: stored.sessionId ?? undefined,
    });
    const newRefresh = signRefreshToken({
      sub: stored.user.id,
      sessionId: stored.sessionId ?? undefined,
    });

    await prisma.refreshToken.create({
      data: {
        userId: stored.user.id,
        sessionId: stored.sessionId,
        tokenHash: sha256(newRefresh.token),
        expiresAt: newRefresh.expiresAt,
      },
    });

    setAuthCookies(res, newAccess, newRefresh.token);
    res.json({ accessToken: newAccess });
  } catch (err) {
    clearAuthCookies(res);
    next(err instanceof AppError ? err : new UnauthorizedError('Invalid refresh token'));
  }
});

// -----------------------------------------------------------------------------
// Logout
// -----------------------------------------------------------------------------
router.post('/logout', async (req: Request, res: Response) => {
  const rawToken = req.cookies?.spot_refresh_token as string | undefined;
  if (rawToken) {
    await prisma.refreshToken
      .updateMany({
        where: { tokenHash: sha256(rawToken) },
        data: { revokedAt: new Date() },
      })
      .catch(() => {});
  }
  clearAuthCookies(res);
  res.json({ message: 'Logged out successfully' });
});

// -----------------------------------------------------------------------------
// Current User Profile (Strictly Scoped by Role)
// -----------------------------------------------------------------------------
router.get('/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phoneNumber: true,
        avatarUrl: true,
        role: true,
        status: true,
        permissions: true,
        lastLoginAt: true,
        studentProfile: {
          select: {
            id: true,
            rollNumber: true,
            semester: true,
            batchYear: true,
            course: { select: { id: true, code: true, name: true, department: true } },
          },
        },
        teacherProfile: {
          select: {
            id: true,
            employeeId: true,
            department: true,
            verificationStatus: true,
          },
        },
        adminProfile: {
          select: { id: true, title: true, isSuperAdmin: true },
        },
      },
    });

    res.json({ user });
  } catch (err) {
    next(err);
  }
});

export default router;
