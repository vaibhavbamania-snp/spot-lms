import { Router, Request, Response, NextFunction } from 'express';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { moderateMessage } from '../services/moderation';

const router = Router();
router.use(authenticate);

// Fetch messages for a class (with optional search & pinned filter)
router.get('/:classId/messages', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { classId } = req.params;
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const pinnedOnly = req.query.pinned === 'true';

    const messages = await prisma.message.findMany({
      where: {
        classId,
        isDeleted: false,
        ...(pinnedOnly ? { isPinned: true } : {}),
        ...(search
          ? {
              filteredContent: { contains: search, mode: 'insensitive' },
            }
          : {}),
      },
      include: {
        sender: {
          select: { id: true, fullName: true, role: true },
        },
        replyTo: {
          select: {
            id: true,
            filteredContent: true,
            sender: { select: { fullName: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });

    // Privacy check: strip rawContent for students
    const sanitized = messages.map((m) => ({
      id: m.id,
      classId: m.classId,
      sender: m.sender,
      content: m.filteredContent,
      rawContent: req.user!.role === UserRole.STUDENT ? undefined : m.rawContent,
      isAnnouncement: m.isAnnouncement,
      isPinned: m.isPinned,
      isFlagged: m.isFlagged,
      flagReason: req.user!.role === UserRole.STUDENT ? undefined : m.flagReason,
      isEdited: m.isEdited,
      replyTo: m.replyTo,
      mentions: m.mentions,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));

    res.json({ messages: sanitized });
  } catch (err) {
    next(err);
  }
});

// Edit own message
router.patch(
  '/messages/:messageId',
  validate({ body: z.object({ content: z.string().trim().min(1).max(2000) }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const msg = await prisma.message.findUnique({ where: { id: req.params.messageId } });
      if (!msg || msg.isDeleted) throw new NotFoundError('Message not found');
      if (msg.senderId !== req.user!.id && req.user!.role === UserRole.STUDENT) {
        throw new ForbiddenError('You can only edit your own messages');
      }

      const mod = await moderateMessage(req.user!.id, req.body.content, true);
      const updated = await prisma.message.update({
        where: { id: msg.id },
        data: {
          rawContent: req.body.content,
          filteredContent: mod.cleanContent,
          isFlagged: mod.isBlocked,
          flagReason: mod.reasons.join(', ') || null,
          isEdited: true,
        },
        include: { sender: { select: { id: true, fullName: true, role: true } } },
      });

      res.json({ message: { ...updated, content: updated.filteredContent } });
    } catch (err) {
      next(err);
    }
  }
);

// Soft-delete message (owner, teacher, or admin)
router.delete('/messages/:messageId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const msg = await prisma.message.findUnique({ where: { id: req.params.messageId } });
    if (!msg) throw new NotFoundError('Message not found');
    const isStaff = req.user!.role === UserRole.TEACHER || req.user!.role === UserRole.ADMIN;
    if (msg.senderId !== req.user!.id && !isStaff) {
      throw new ForbiddenError('Not authorized to delete this message');
    }
    await prisma.message.update({
      where: { id: msg.id },
      data: { isDeleted: true },
    });
    res.json({ status: 'deleted', messageId: msg.id });
  } catch (err) {
    next(err);
  }
});

// Pin / unpin message (Teacher / Admin)
router.patch('/messages/:messageId/pin', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.user!.role === UserRole.STUDENT) {
      throw new ForbiddenError('Only teachers or administrators can pin messages');
    }
    const msg = await prisma.message.findUnique({ where: { id: req.params.messageId } });
    if (!msg) throw new NotFoundError('Message not found');
    const updated = await prisma.message.update({
      where: { id: msg.id },
      data: { isPinned: !msg.isPinned },
    });
    res.json({ message: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
