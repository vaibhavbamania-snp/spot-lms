import { NotificationType } from '@prisma/client';
import { Server as SocketIOServer } from 'socket.io';
import { prisma } from '../db/prisma';

let ioRef: SocketIOServer | null = null;

export function registerSocketIOForNotifications(io: SocketIOServer) {
  ioRef = io;
}

export async function createNotification(params: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  linkUrl?: string;
}) {
  const notification = await prisma.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      linkUrl: params.linkUrl ?? null,
    },
  });

  if (ioRef) {
    ioRef.to(`user:${params.userId}`).emit('notification:new', notification);
  }
  return notification;
}

export async function notifyCourseStudents(params: {
  courseId: string;
  type: NotificationType;
  title: string;
  body: string;
  linkUrl?: string;
}) {
  const enrollments = await prisma.enrollment.findMany({
    where: { courseId: params.courseId },
    select: { student: { select: { userId: true } } },
  });
  const userIds = Array.from(new Set(enrollments.map((e) => e.student.userId)));
  if (userIds.length === 0) return;

  await prisma.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      type: params.type,
      title: params.title,
      body: params.body,
      linkUrl: params.linkUrl ?? null,
    })),
  });

  if (ioRef) {
    for (const userId of userIds) {
      ioRef.to(`user:${userId}`).emit('notification:new', {
        type: params.type,
        title: params.title,
        body: params.body,
        linkUrl: params.linkUrl ?? null,
        isRead: false,
        createdAt: new Date().toISOString(),
      });
    }
  }
}
