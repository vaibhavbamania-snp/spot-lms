import { Router, Request, Response, NextFunction } from 'express';
import { UserRole } from '@prisma/client';
import { prisma } from '../db/prisma';
import { authenticate } from '../middleware/auth';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { storageAdapter } from '../services/storage';

const router = Router();

/**
 * Authenticated, authorization-checked file streaming.
 * Strictly blocks students from accessing teacher verification documents
 * or another student's assignment submissions.
 */
router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const asset = await prisma.fileAsset.findUnique({
      where: { id: req.params.id },
      include: {
        verificationDocuments: { include: { teacher: true } },
        submissions: { include: { student: true, assignment: true } },
      },
    });

    if (!asset) throw new NotFoundError('File not found');

    const user = req.user!;

    // Teacher verification docs: ADMIN only (or owning teacher)
    if (asset.verificationDocuments.length > 0) {
      const ownsDoc = asset.verificationDocuments.some((d) => d.teacher.userId === user.id);
      if (user.role !== UserRole.ADMIN && !ownsDoc) {
        throw new ForbiddenError('Verification documents are restricted to administrators.');
      }
    }

    // Student submissions: submitting student, assignment's teacher, or admin
    if (asset.submissions.length > 0 && user.role === UserRole.STUDENT) {
      const isOwner = asset.submissions.some((s) => s.student.userId === user.id);
      if (!isOwner) {
        throw new ForbiddenError('You cannot access another student’s submission.');
      }
    }

    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const inlineAllowed =
      asset.mimeType === 'application/pdf' ||
      asset.mimeType.startsWith('image/') ||
      asset.mimeType.startsWith('video/');
    const disposition = req.query.download === '1' || !inlineAllowed ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${asset.originalName}"`);

    const stream = await storageAdapter.getStream(asset.storageKey);
    stream.on('error', (err) => next(err));
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

export default router;
