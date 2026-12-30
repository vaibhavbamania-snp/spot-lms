import { Request, Response, NextFunction } from 'express';
import { AccountStatus, UserRole } from '@prisma/client';
import { prisma } from '../db/prisma';
import { verifyAccessToken } from '../utils/crypto';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.spot_access_token as string | undefined;
  return cookieToken ?? null;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      throw new UnauthorizedError('Missing authentication token');
    }

    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        studentProfile: { select: { id: true } },
        teacherProfile: { select: { id: true, verificationStatus: true } },
        adminProfile: { select: { id: true } },
      },
    });

    if (!user) {
      throw new UnauthorizedError('Account not found');
    }

    if (user.status === AccountStatus.SUSPENDED) {
      throw new ForbiddenError('Your account has been suspended. Please contact the administrator.');
    }

    if (user.status === AccountStatus.REJECTED) {
      throw new ForbiddenError('Your registration was rejected. Access is denied.');
    }

    if (user.role === UserRole.TEACHER) {
      if (
        user.status === AccountStatus.PENDING_VERIFICATION ||
        user.teacherProfile?.verificationStatus !== AccountStatus.ACTIVE
      ) {
        throw new ForbiddenError('Your teacher account is pending administrator verification.');
      }
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      permissions: user.permissions,
      studentId: user.studentProfile?.id,
      teacherId: user.teacherProfile?.id,
      adminId: user.adminProfile?.id,
      sessionId: payload.sessionId,
    };

    next();
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      next(err);
      return;
    }
    next(new UnauthorizedError('Invalid or expired authentication token'));
  }
}

export function authorizeRoles(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new ForbiddenError(`Role ${req.user.role} is not allowed to access this resource`));
      return;
    }
    next();
  };
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (req.user.permissions.includes('*') || req.user.permissions.includes(permission)) {
      next();
      return;
    }
    next(new ForbiddenError(`Missing required permission: ${permission}`));
  };
}
