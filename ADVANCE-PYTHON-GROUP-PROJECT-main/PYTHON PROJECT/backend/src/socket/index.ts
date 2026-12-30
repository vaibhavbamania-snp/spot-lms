import http from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { AccountStatus, ClassStatus, NotificationType, UserRole, ViolationType } from '@prisma/client';
import { prisma } from '../db/prisma';
import { corsOrigins } from '../config/env';
import { verifyAccessToken } from '../utils/crypto';
import { logger } from '../utils/logger';
import { moderateMessage } from '../services/moderation';
import { calculateFocusScore, computeWatchedSeconds, mergeWatchRanges, WatchRange } from '../services/video';
import { registerSocketIOForNotifications } from '../services/notifications';
import { setSocketIO } from './ioRef';

interface SocketUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  studentId?: string;
  teacherId?: string;
}

interface ParticipantState {
  socketId: string;
  userId: string;
  studentId?: string;
  name: string;
  role: UserRole;
  isMicMuted: boolean;
  isCameraMuted: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  isTabActive: boolean;
  joinedAt: number;
  awayStartedAt?: number;
}

// roomParticipants: classId -> Map<userId, ParticipantState>
const roomParticipants = new Map<string, Map<string, ParticipantState>>();

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function getPublicParticipants(classId: string, viewerRole: UserRole) {
  const map = roomParticipants.get(classId);
  if (!map) return [];
  return Array.from(map.values()).map((p) => ({
    userId: p.userId,
    name: p.name,
    role: p.role,
    isMicMuted: p.isMicMuted,
    isCameraMuted: p.isCameraMuted,
    isScreenSharing: p.isScreenSharing,
    isHandRaised: p.isHandRaised,
    // Privacy: hide away/focus status of peers from students
    isTabActive: viewerRole === UserRole.STUDENT ? undefined : p.isTabActive,
  }));
}

export function initSocketIO(server: http.Server): SocketIOServer {
  const io = new SocketIOServer(server, {
    cors: {
      origin: corsOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  setSocketIO(io);
  registerSocketIOForNotifications(io);

  // Strict JWT authentication on Socket.IO handshake
  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token as string | undefined;
      const cookieMap = parseCookies(socket.handshake.headers.cookie);
      const token = authToken || cookieMap['spot_access_token'];
      if (!token) return next(new Error('Authentication required'));

      const payload = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        include: {
          studentProfile: { select: { id: true } },
          teacherProfile: { select: { id: true, verificationStatus: true } },
        },
      });

      if (!user || user.status !== AccountStatus.ACTIVE) {
        return next(new Error('Account is not active'));
      }
      if (user.role === UserRole.TEACHER && user.teacherProfile?.verificationStatus !== AccountStatus.ACTIVE) {
        return next(new Error('Teacher verification pending'));
      }

      const socketUser: SocketUser = {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        studentId: user.studentProfile?.id,
        teacherId: user.teacherProfile?.id,
      };
      socket.data.user = socketUser;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as SocketUser;
    socket.join(`user:${user.id}`);
    logger.debug('Socket connected', { userId: user.id, role: user.role });

    let activeClassId: string | null = null;

    // -------------------------------------------------------------------------
    // Join Live Classroom
    // -------------------------------------------------------------------------
    socket.on('class:join', async (payload: { classId: string }, ack?: (res: unknown) => void) => {
      try {
        const classId = payload?.classId;
        if (!classId) return;

        const cls = await prisma.classSession.findUnique({
          where: { id: classId },
          select: { id: true, isRoomLocked: true, status: true, teacherId: true, chatLocked: true, currentVideoUrl: true, currentVideoTitle: true, currentVideoType: true },
        });
        if (!cls) {
          ack?.({ error: 'Classroom not found' });
          return;
        }
        if (cls.status === ClassStatus.ENDED && user.role === UserRole.STUDENT) {
          ack?.({ error: 'This class session has ended' });
          return;
        }
        if (cls.isRoomLocked && user.role === UserRole.STUDENT) {
          ack?.({ error: 'This classroom is currently locked by the teacher' });
          return;
        }

        activeClassId = classId;
        socket.join(`class:${classId}`);
        if (user.role === UserRole.TEACHER || user.role === UserRole.ADMIN) {
          socket.join(`class:${classId}:staff`);
        }

        let map = roomParticipants.get(classId);
        if (!map) {
          map = new Map();
          roomParticipants.set(classId, map);
        }

        const pState: ParticipantState = {
          socketId: socket.id,
          userId: user.id,
          studentId: user.studentId,
          name: user.fullName,
          role: user.role,
          isMicMuted: false,
          isCameraMuted: false,
          isScreenSharing: false,
          isHandRaised: false,
          isTabActive: true,
          joinedAt: Date.now(),
        };
        map.set(user.id, pState);

        // Record attendance join for students
        if (user.role === UserRole.STUDENT && user.studentId) {
          await prisma.attendance.upsert({
            where: { classId_studentId: { classId, studentId: user.studentId } },
            update: { leaveTime: null },
            create: { classId, studentId: user.studentId, joinTime: new Date() },
          });
        }

        socket.to(`class:${classId}`).emit('webrtc:peer-joined', {
          peerId: user.id,
          name: user.fullName,
          role: user.role,
        });

        io.to(`class:${classId}:staff`).emit('class:participants', {
          participants: getPublicParticipants(classId, UserRole.TEACHER),
        });
        socket.to(`class:${classId}`).emit('class:participants-public', {
          participants: getPublicParticipants(classId, UserRole.STUDENT),
        });

        ack?.({
          ok: true,
          participants: getPublicParticipants(classId, user.role),
          classState: cls,
        });
      } catch (err) {
        logger.error('class:join error', { error: String(err) });
        ack?.({ error: 'Failed to join classroom' });
      }
    });

    // -------------------------------------------------------------------------
    // Real-Time WebRTC Signaling (Offer, Answer, ICE)
    // -------------------------------------------------------------------------
    socket.on('webrtc:signal', (payload: { targetUserId: string; type: 'offer' | 'answer' | 'ice-candidate'; data: unknown }) => {
      if (!activeClassId || !payload?.targetUserId) return;
      const target = roomParticipants.get(activeClassId)?.get(payload.targetUserId);
      if (!target) return;

      io.to(target.socketId).emit('webrtc:signal', {
        fromUserId: user.id,
        fromName: user.fullName,
        fromRole: user.role,
        type: payload.type,
        data: payload.data,
      });
    });

    socket.on('media:state', (payload: { isMicMuted?: boolean; isCameraMuted?: boolean; isScreenSharing?: boolean; isHandRaised?: boolean }) => {
      if (!activeClassId) return;
      const p = roomParticipants.get(activeClassId)?.get(user.id);
      if (!p) return;

      if (typeof payload.isMicMuted === 'boolean') p.isMicMuted = payload.isMicMuted;
      if (typeof payload.isCameraMuted === 'boolean') p.isCameraMuted = payload.isCameraMuted;
      if (typeof payload.isScreenSharing === 'boolean') p.isScreenSharing = payload.isScreenSharing;
      if (typeof payload.isHandRaised === 'boolean') p.isHandRaised = payload.isHandRaised;

      io.to(`class:${activeClassId}`).emit('media:state-updated', {
        userId: user.id,
        name: user.fullName,
        isMicMuted: p.isMicMuted,
        isCameraMuted: p.isCameraMuted,
        isScreenSharing: p.isScreenSharing,
        isHandRaised: p.isHandRaised,
      });
    });

    // -------------------------------------------------------------------------
    // Emoji Reactions
    // -------------------------------------------------------------------------
    socket.on('class:reaction', (payload: { emoji: string }) => {
      if (!activeClassId || !payload?.emoji) return;
      const allowed = new Set(['👏', '💡', '❓', '🚀', '👍', '❤️', '🎉', '✋']);
      if (!allowed.has(payload.emoji)) return;
      io.to(`class:${activeClassId}`).emit('class:reaction', {
        id: `${Date.now()}-${Math.random()}`,
        userId: user.id,
        name: user.fullName,
        emoji: payload.emoji,
      });
    });

    // -------------------------------------------------------------------------
    // Classroom Chat + Full Moderation (Abuse, Spam, Repeats, Caps, Detoxify)
    // -------------------------------------------------------------------------
    socket.on(
      'chat:send',
      async (
        payload: { content: string; replyToId?: string; isAnnouncement?: boolean },
        ack?: (res: unknown) => void
      ) => {
        try {
          if (!activeClassId) return;
          const raw = (payload?.content ?? '').trim().slice(0, 2000);
          if (!raw) return;

          const cls = await prisma.classSession.findUnique({
            where: { id: activeClassId },
            include: { teacher: { select: { userId: true } } },
          });
          if (!cls) return;

          const isStaff = user.role === UserRole.TEACHER || user.role === UserRole.ADMIN;

          if (cls.chatLocked && !isStaff) {
            ack?.({ error: 'Classroom chat is locked by the teacher.' });
            return;
          }

          // Server-enforced mute check (fixes old bug!)
          if (user.role === UserRole.STUDENT && user.studentId) {
            const att = await prisma.attendance.findUnique({
              where: { classId_studentId: { classId: activeClassId, studentId: user.studentId } },
            });
            if (att?.isMuted) {
              ack?.({ error: 'You are currently muted in chat by the teacher or moderation system.' });
              return;
            }
          }

          const mod = isStaff
            ? { cleanContent: raw, isBlocked: false, reasons: [], severity: 'LOW' as const, source: 'RULES' as const }
            : await moderateMessage(user.id, raw);

          // Extract @mentions
          const mentions = Array.from(raw.matchAll(/@([a-zA-Z0-9_]+)/g)).map((m) => m[1]);

          const saved = await prisma.message.create({
            data: {
              classId: activeClassId,
              senderId: user.id,
              rawContent: raw,
              filteredContent: mod.cleanContent,
              isAnnouncement: isStaff && Boolean(payload.isAnnouncement),
              isFlagged: mod.isBlocked,
              flagReason: mod.reasons.join(', ') || null,
              replyToId: payload.replyToId || null,
              mentions,
            },
            include: {
              sender: { select: { id: true, fullName: true, role: true } },
              replyTo: {
                select: { id: true, filteredContent: true, sender: { select: { fullName: true } } },
              },
            },
          });

          if (mod.isBlocked && !isStaff && user.studentId) {
            const att = await prisma.attendance.upsert({
              where: { classId_studentId: { classId: activeClassId, studentId: user.studentId } },
              update: {
                strikes: { increment: 1 },
                warningCount: { increment: 1 },
              },
              create: {
                classId: activeClassId,
                studentId: user.studentId,
                strikes: 1,
                warningCount: 1,
              },
            });

            const autoMuted = att.strikes >= 3;
            if (autoMuted) {
              await prisma.attendance.update({
                where: { id: att.id },
                data: { isMuted: true },
              });
            }

            const focusScore = calculateFocusScore({
              tabSwitches: att.tabSwitchCount,
              blurCount: att.windowBlurCount,
              awaySeconds: att.awayDurationSeconds,
              strikes: att.strikes,
            });
            await prisma.attendance.update({
              where: { id: att.id },
              data: { focusPercentage: focusScore },
            });

            await prisma.warning.create({
              data: {
                userId: user.id,
                classId: activeClassId,
                violationType: mod.violationType ?? ViolationType.ABUSIVE_LANGUAGE,
                severity: mod.severity,
                details: `Chat moderation (${mod.source}): ${mod.reasons.join(', ')}`,
              },
            });

            socket.emit('moderation:warning', {
              message: autoMuted
                ? 'You have been muted in chat after reaching 3 moderation strikes.'
                : `Moderation warning (${att.strikes}/3 strikes): ${mod.reasons.join(', ')}`,
              strikes: att.strikes,
              isMuted: autoMuted,
            });

            io.to(`class:${activeClassId}:staff`).emit('class:incident', {
              type: 'MODERATION',
              studentName: user.fullName,
              severity: mod.severity,
              details: `${user.fullName}: ${mod.reasons.join(', ')} (Strike ${att.strikes}/3)`,
              rawContent: raw,
              timestamp: new Date().toISOString(),
            });
          }

          io.to(`class:${activeClassId}`).emit('chat:message', {
            id: saved.id,
            classId: saved.classId,
            sender: saved.sender,
            content: saved.filteredContent,
            isAnnouncement: saved.isAnnouncement,
            isPinned: saved.isPinned,
            isFlagged: saved.isFlagged,
            isEdited: saved.isEdited,
            replyTo: saved.replyTo,
            mentions: saved.mentions,
            createdAt: saved.createdAt,
          });

          ack?.({ ok: true, id: saved.id, flagged: mod.isBlocked });
        } catch (err) {
          logger.error('chat:send error', { error: String(err) });
          ack?.({ error: 'Failed to send message' });
        }
      }
    );

    socket.on('chat:delete', async (payload: { messageId: string }) => {
      if (!activeClassId || !payload?.messageId) return;
      const msg = await prisma.message.findUnique({ where: { id: payload.messageId } });
      if (!msg) return;
      const isStaff = user.role === UserRole.TEACHER || user.role === UserRole.ADMIN;
      if (msg.senderId !== user.id && !isStaff) return;
      await prisma.message.update({ where: { id: msg.id }, data: { isDeleted: true } });
      io.to(`class:${activeClassId}`).emit('chat:deleted', { messageId: msg.id });
    });

    socket.on('chat:pin', async (payload: { messageId: string }) => {
      if (!activeClassId || user.role === UserRole.STUDENT || !payload?.messageId) return;
      const msg = await prisma.message.findUnique({ where: { id: payload.messageId } });
      if (!msg) return;
      const updated = await prisma.message.update({ where: { id: msg.id }, data: { isPinned: !msg.isPinned } });
      io.to(`class:${activeClassId}`).emit('chat:pinned', { messageId: updated.id, isPinned: updated.isPinned });
    });

    // -------------------------------------------------------------------------
    // Live Telemetry: Tab Switch, Blur, Away Duration, Verified Video Progress
    // -------------------------------------------------------------------------
    socket.on('telemetry:visibility', async (payload: { isActive: boolean }) => {
      if (!activeClassId || user.role !== UserRole.STUDENT || !user.studentId) return;
      const p = roomParticipants.get(activeClassId)?.get(user.id);
      const isActive = Boolean(payload?.isActive);
      const now = Date.now();

      const att = await prisma.attendance.upsert({
        where: { classId_studentId: { classId: activeClassId, studentId: user.studentId } },
        update: {},
        create: { classId: activeClassId, studentId: user.studentId },
      });

      let addedAway = 0;
      let tabSwitchCount = att.tabSwitchCount;
      let warningCount = att.warningCount;

      if (!isActive) {
        tabSwitchCount += 1;
        warningCount += 1;
        if (p) {
          p.isTabActive = false;
          p.awayStartedAt = now;
        }
        await prisma.warning.create({
          data: {
            userId: user.id,
            classId: activeClassId,
            violationType: ViolationType.TAB_SWITCH,
            severity: 'MEDIUM',
            details: `Tab switch #${tabSwitchCount} during live class`,
          },
        });
      } else if (p?.awayStartedAt) {
        addedAway = Math.round(((now - p.awayStartedAt) / 1000) * 10) / 10;
        p.isTabActive = true;
        p.awayStartedAt = undefined;
      }

      const awayDurationSeconds = att.awayDurationSeconds + addedAway;
      const focusPercentage = calculateFocusScore({
        tabSwitches: tabSwitchCount,
        blurCount: att.windowBlurCount,
        awaySeconds: awayDurationSeconds,
        strikes: att.strikes,
      });

      await prisma.attendance.update({
        where: { id: att.id },
        data: { tabSwitchCount, warningCount, awayDurationSeconds, focusPercentage },
      });

      io.to(`class:${activeClassId}:staff`).emit('telemetry:student-updated', {
        userId: user.id,
        studentId: user.studentId,
        studentName: user.fullName,
        isTabActive: isActive,
        tabSwitchCount,
        windowBlurCount: att.windowBlurCount,
        awayDurationSeconds,
        focusPercentage,
        watchPercentage: att.watchPercentage,
      });

      if (!isActive) {
        io.to(`class:${activeClassId}:staff`).emit('class:incident', {
          type: 'TAB_SWITCH',
          studentName: user.fullName,
          severity: 'MEDIUM',
          details: `${user.fullName} switched tabs (Switch #${tabSwitchCount})`,
          timestamp: new Date().toISOString(),
        });
      }
    });

    socket.on('telemetry:blur', async () => {
      if (!activeClassId || user.role !== UserRole.STUDENT || !user.studentId) return;
      const att = await prisma.attendance.upsert({
        where: { classId_studentId: { classId: activeClassId, studentId: user.studentId } },
        update: { windowBlurCount: { increment: 1 } },
        create: { classId: activeClassId, studentId: user.studentId, windowBlurCount: 1 },
      });
      const focusPercentage = calculateFocusScore({
        tabSwitches: att.tabSwitchCount,
        blurCount: att.windowBlurCount,
        awaySeconds: att.awayDurationSeconds,
        strikes: att.strikes,
      });
      await prisma.attendance.update({ where: { id: att.id }, data: { focusPercentage } });

      io.to(`class:${activeClassId}:staff`).emit('telemetry:student-updated', {
        userId: user.id,
        studentId: user.studentId,
        studentName: user.fullName,
        tabSwitchCount: att.tabSwitchCount,
        windowBlurCount: att.windowBlurCount,
        focusPercentage,
        watchPercentage: att.watchPercentage,
      });
    });

    socket.on('telemetry:video-progress', async (payload: { startSeconds: number; endSeconds: number; totalDuration: number }) => {
      if (!activeClassId || user.role !== UserRole.STUDENT || !user.studentId) return;
      const start = Number(payload?.startSeconds ?? 0);
      const end = Number(payload?.endSeconds ?? 0);
      const total = Number(payload?.totalDuration ?? 0);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 6) return;

      const att = await prisma.attendance.upsert({
        where: { classId_studentId: { classId: activeClassId, studentId: user.studentId } },
        update: {},
        create: { classId: activeClassId, studentId: user.studentId },
      });
      const ranges: WatchRange[] = JSON.parse(att.watchedRangesJson || '[]');
      const merged = mergeWatchRanges(ranges, start, end);
      const watchedSeconds = computeWatchedSeconds(merged);
      const dur = total > 0 ? total : att.videoTotalSeconds;
      const watchPercentage = dur > 0 ? Math.min(100, Math.round((watchedSeconds / dur) * 1000) / 10) : 0;

      await prisma.attendance.update({
        where: { id: att.id },
        data: {
          watchedRangesJson: JSON.stringify(merged),
          watchedSeconds,
          videoTotalSeconds: dur,
          watchPercentage,
        },
      });

      io.to(`class:${activeClassId}:staff`).emit('telemetry:student-updated', {
        userId: user.id,
        studentId: user.studentId,
        studentName: user.fullName,
        watchPercentage,
        watchedSeconds: Math.round(watchedSeconds),
        focusPercentage: att.focusPercentage,
        tabSwitchCount: att.tabSwitchCount,
        windowBlurCount: att.windowBlurCount,
      });
    });

    // -------------------------------------------------------------------------
    // Teacher Host Commands (Mute/Unmute, Mute All, Kick, Lock, End, Poll)
    // -------------------------------------------------------------------------
    socket.on('host:action', async (payload: { action: string; targetUserId?: string; quizId?: string }) => {
      if (!activeClassId || (user.role !== UserRole.TEACHER && user.role !== UserRole.ADMIN)) return;
      const map = roomParticipants.get(activeClassId);

      if (payload.action === 'MUTE_ALL') {
        io.to(`class:${activeClassId}`).emit('media:force-mute', { by: user.fullName });
      } else if (payload.action === 'MUTE_STUDENT' && payload.targetUserId) {
        const target = map?.get(payload.targetUserId);
        if (target?.studentId) {
          await prisma.attendance.updateMany({
            where: { classId: activeClassId, studentId: target.studentId },
            data: { isMuted: true },
          });
        }
        if (target) {
          io.to(target.socketId).emit('moderation:warning', { message: 'You were muted by the teacher.', isMuted: true });
          io.to(target.socketId).emit('media:force-mute', { by: user.fullName });
        }
      } else if (payload.action === 'UNMUTE_STUDENT' && payload.targetUserId) {
        const target = map?.get(payload.targetUserId);
        if (target?.studentId) {
          await prisma.attendance.updateMany({
            where: { classId: activeClassId, studentId: target.studentId },
            data: { isMuted: false },
          });
        }
        if (target) {
          io.to(target.socketId).emit('moderation:warning', { message: 'You have been unmuted by the teacher.', isMuted: false });
        }
      } else if (payload.action === 'KICK_STUDENT' && payload.targetUserId) {
        const target = map?.get(payload.targetUserId);
        if (target) {
          io.to(target.socketId).emit('class:kicked', { message: 'You were removed from the classroom by the host.' });
          const targetSock = io.sockets.sockets.get(target.socketId);
          map?.delete(payload.targetUserId);
          // Actually terminate the socket connection (fixes old bug!)
          targetSock?.disconnect(true);
          io.to(`class:${activeClassId}:staff`).emit('class:participants', {
            participants: getPublicParticipants(activeClassId, UserRole.TEACHER),
          });
        }
      } else if (payload.action === 'LOCK_ROOM') {
        await prisma.classSession.update({ where: { id: activeClassId }, data: { isRoomLocked: true } });
        io.to(`class:${activeClassId}`).emit('class:controls-updated', { isRoomLocked: true });
      } else if (payload.action === 'UNLOCK_ROOM') {
        await prisma.classSession.update({ where: { id: activeClassId }, data: { isRoomLocked: false } });
        io.to(`class:${activeClassId}`).emit('class:controls-updated', { isRoomLocked: false });
      } else if (payload.action === 'END_MEETING') {
        await prisma.classSession.update({
          where: { id: activeClassId },
          data: { status: ClassStatus.ENDED, actualEnd: new Date() },
        });
        io.to(`class:${activeClassId}`).emit('class:ended', { message: 'The teacher has ended this live session.' });
      } else if (payload.action === 'START_QUIZ' && payload.quizId) {
        await prisma.classSession.update({ where: { id: activeClassId }, data: { activeQuizId: payload.quizId } });
        io.to(`class:${activeClassId}`).emit('quiz:started', { quizId: payload.quizId });
      }
    });

    // Live Polls
    socket.on('poll:create', async (payload: { question: string; options: string[] }) => {
      if (!activeClassId || user.role === UserRole.STUDENT) return;
      if (!payload?.question || !Array.isArray(payload.options) || payload.options.length < 2) return;
      const poll = await prisma.poll.create({
        data: {
          classId: activeClassId,
          question: payload.question.trim().slice(0, 300),
          options: payload.options.slice(0, 6).map((o) => o.trim().slice(0, 120)),
          isActive: true,
        },
        include: { votes: true },
      });
      io.to(`class:${activeClassId}`).emit('poll:created', poll);
    });

    socket.on('poll:vote', async (payload: { pollId: string; optionIndex: number }) => {
      if (!activeClassId || user.role !== UserRole.STUDENT || !user.studentId) return;
      await prisma.pollVote.upsert({
        where: { pollId_studentId: { pollId: payload.pollId, studentId: user.studentId } },
        update: { optionIndex: payload.optionIndex },
        create: { pollId: payload.pollId, studentId: user.studentId, optionIndex: payload.optionIndex },
      });
      const updated = await prisma.poll.findUnique({
        where: { id: payload.pollId },
        include: { votes: { select: { optionIndex: true } } },
      });
      if (updated) {
        io.to(`class:${activeClassId}`).emit('poll:updated', updated);
      }
    });

    // -------------------------------------------------------------------------
    // Disconnect & Attendance Duration Persistence
    // -------------------------------------------------------------------------
    socket.on('disconnect', async () => {
      if (!activeClassId) return;
      const map = roomParticipants.get(activeClassId);
      const p = map?.get(user.id);
      if (p) {
        const elapsedSec = Math.max(0, Math.round((Date.now() - p.joinedAt) / 1000));
        map?.delete(user.id);
        if (map && map.size === 0) roomParticipants.delete(activeClassId);

        if (user.role === UserRole.STUDENT && user.studentId) {
          await prisma.attendance
            .updateMany({
              where: { classId: activeClassId, studentId: user.studentId },
              data: {
                leaveTime: new Date(),
                durationSeconds: { increment: elapsedSec },
              },
            })
            .catch(() => {});
        }
      }

      socket.to(`class:${activeClassId}`).emit('webrtc:peer-left', { peerId: user.id });
      io.to(`class:${activeClassId}:staff`).emit('class:participants', {
        participants: getPublicParticipants(activeClassId, UserRole.TEACHER),
      });
    });
  });

  // Notify admins helper export not needed; uses createNotification
  void NotificationType;
  return io;
}
