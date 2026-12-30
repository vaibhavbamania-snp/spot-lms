import { PrismaClient, UserRole, AccountStatus, ClassStatus, ResourceType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const rounds = Number(process.env.BCRYPT_ROUNDS || 12);
  const hash = (pw: string) => bcrypt.hash(pw, rounds);

  console.log('[Seed] Seeding SPOT LMS database...');

  // 1. Admin
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@spotlms.edu' },
    update: {},
    create: {
      email: 'admin@spotlms.edu',
      passwordHash: await hash('Admin@12345'),
      fullName: 'Dr. Kavita Rao',
      phoneNumber: '+91-9800000001',
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      permissions: ['*'],
      adminProfile: {
        create: {
          title: 'Chief Academic Administrator',
          isSuperAdmin: true,
        },
      },
    },
  });

  // 2. Approved Teacher
  const teacherUser = await prisma.user.upsert({
    where: { email: 'sharma@spotlms.edu' },
    update: {},
    create: {
      email: 'sharma@spotlms.edu',
      passwordHash: await hash('Teacher@12345'),
      fullName: 'Prof. Sharma',
      phoneNumber: '+91-9800000002',
      role: UserRole.TEACHER,
      status: AccountStatus.ACTIVE,
      permissions: ['CLASS_HOST', 'QUIZ_MANAGE', 'ASSIGNMENT_MANAGE', 'ATTENDANCE_EXPORT'],
      teacherProfile: {
        create: {
          employeeId: 'EMP-1001',
          department: 'Computer Science & Cyber Ethics',
          verificationStatus: AccountStatus.ACTIVE,
          verifiedAt: new Date(),
          verifiedById: adminUser.id,
        },
      },
    },
    include: { teacherProfile: true },
  });

  // 3. Pending Teacher (for Admin Verification Queue demo)
  await prisma.user.upsert({
    where: { email: 'pending.teacher@spotlms.edu' },
    update: {},
    create: {
      email: 'pending.teacher@spotlms.edu',
      passwordHash: await hash('Teacher@12345'),
      fullName: 'Ananya Verma',
      phoneNumber: '+91-9800000099',
      role: UserRole.TEACHER,
      status: AccountStatus.PENDING_VERIFICATION,
      teacherProfile: {
        create: {
          employeeId: 'EMP-1042',
          department: 'Information Security',
          verificationStatus: AccountStatus.PENDING_VERIFICATION,
        },
      },
    },
  });

  // 4. Course & Subjects
  const course = await prisma.course.upsert({
    where: { code: 'BSC-CS-2025' },
    update: {},
    create: {
      code: 'BSC-CS-2025',
      name: 'B.Sc. Computer Science & Digital Integrity',
      description: 'Core undergraduate program covering cybersecurity, ethics, algorithms, and systems.',
      department: 'Computer Science',
    },
  });

  const subject = await prisma.subject.upsert({
    where: { code: 'CS-301' },
    update: {},
    create: {
      code: 'CS-301',
      name: 'Advanced Cyber Ethics & Online Learning Privacy',
      description: 'Online safety, transparent telemetry, cryptography, and digital etiquette.',
      courseId: course.id,
      teacherId: teacherUser.teacherProfile!.id,
    },
  });

  // 5. Students
  const seedStudents = [
    { email: 'aarav@student.spotlms.edu', roll: 'UNI-2025-001', name: 'Aarav Patel' },
    { email: 'priya@student.spotlms.edu', roll: 'UNI-2025-002', name: 'Priya Sen' },
    { email: 'rohan@student.spotlms.edu', roll: 'UNI-2025-003', name: 'Rohan Mehta' },
  ];

  const students = [];
  for (const s of seedStudents) {
    const u = await prisma.user.upsert({
      where: { email: s.email },
      update: {},
      create: {
        email: s.email,
        passwordHash: await hash('Student@12345'),
        fullName: s.name,
        role: UserRole.STUDENT,
        status: AccountStatus.ACTIVE,
        studentProfile: {
          create: {
            rollNumber: s.roll,
            courseId: course.id,
            semester: 3,
            batchYear: 2025,
          },
        },
      },
      include: { studentProfile: true },
    });

    await prisma.enrollment.upsert({
      where: {
        studentId_courseId: {
          studentId: u.studentProfile!.id,
          courseId: course.id,
        },
      },
      update: {},
      create: {
        studentId: u.studentProfile!.id,
        courseId: course.id,
      },
    });
    students.push(u);
  }

  // 6. Live Classroom Session (migrated from existing ROOM-101)
  const now = new Date();
  const inTwoHours = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const classSession = await prisma.classSession.upsert({
    where: { roomCode: 'ROOM-101' },
    update: {},
    create: {
      roomCode: 'ROOM-101',
      title: 'Online Privacy, Digital Safety & Data Integrity',
      description: 'Interactive live session with verified lecture playback and moderated chat.',
      subjectId: subject.id,
      teacherId: teacherUser.teacherProfile!.id,
      status: ClassStatus.LIVE,
      scheduledStart: now,
      scheduledEnd: inTwoHours,
      actualStart: now,
      currentVideoUrl: 'https://www.youtube.com/watch?v=inWWhr5tnEA',
      currentVideoTitle: 'Cyber Security In 7 Minutes — Safety & Privacy',
      currentVideoType: 'youtube',
      videoEnabled: true,
      strictProctoring: true,
    },
  });

  // 7. Welcome Message
  const existingMsg = await prisma.message.findFirst({ where: { classId: classSession.id } });
  if (!existingMsg) {
    await prisma.message.create({
      data: {
        classId: classSession.id,
        senderId: teacherUser.id,
        rawContent: 'Welcome everyone! Please watch the assigned video completely and stay focused on this tab.',
        filteredContent: 'Welcome everyone! Please watch the assigned video completely and stay focused on this tab.',
        isAnnouncement: true,
        isPinned: true,
      },
    });
  }

  // 8. Seed Proctored Quiz (migrated from existing quiz-101)
  const existingQuiz = await prisma.quiz.findFirst({ where: { title: 'Digital Privacy & Integrity Check' } });
  const quiz = existingQuiz ?? await prisma.quiz.create({
    data: {
      subjectId: subject.id,
      teacherId: teacherUser.teacherProfile!.id,
      title: 'Digital Privacy & Integrity Check',
      description: 'Verify your understanding of student data privacy, telemetry, and digital etiquette.',
      timeLimitMinutes: 10,
      maxViolations: 3,
      requireFullscreen: true,
      preventCopyPaste: true,
      isPublished: true,
      availableFrom: new Date(now.getTime() - 60 * 60 * 1000),
      availableUntil: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      questions: {
        create: [
          {
            prompt: 'Why is transparency essential when monitoring student classroom activities?',
            options: [
              'It prevents confusion by letting students know exactly what telemetry is shared',
              'It allows secret surveillance without student consent',
              'It slows down network connections intentionally',
              'It disables video streaming',
            ],
            correctOptionIndex: 0,
            points: 10,
            orderIndex: 0,
          },
          {
            prompt: 'Which browser event is triggered when a student leaves the classroom tab?',
            options: [
              'onresize',
              'visibilitychange (document.hidden = true)',
              'onvolumechange',
              'onhashchange',
            ],
            correctOptionIndex: 1,
            points: 10,
            orderIndex: 1,
          },
          {
            prompt: 'What is considered good digital etiquette during live peer video sessions?',
            options: [
              'Posting abusive messages in chat',
              'Using the Raise Hand feature and staying constructive',
              'Switching tabs to play video games during lecture',
              'Ignoring teacher instructions',
            ],
            correctOptionIndex: 1,
            points: 10,
            orderIndex: 2,
          },
        ],
      },
    },
  });

  await prisma.classSession.update({
    where: { id: classSession.id },
    data: { activeQuizId: quiz.id },
  });

  // 9. Seed Assignment
  const existingAssignment = await prisma.assignment.findFirst({ where: { title: 'Case Study: Ethical Telemetry Design' } });
  if (!existingAssignment) {
    await prisma.assignment.create({
      data: {
        subjectId: subject.id,
        teacherId: teacherUser.teacherProfile!.id,
        title: 'Case Study: Ethical Telemetry Design',
        description: 'Submit a 2-page PDF explaining how an LMS can balance academic integrity with student privacy rights.',
        dueAt: new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000),
        maxMarks: 100,
        isPublished: true,
        attachments: {
          create: [
            {
              resourceType: ResourceType.VIDEO,
              title: 'Reference Lecture: Cyber Security Essentials',
              externalUrl: 'https://www.youtube.com/watch?v=inWWhr5tnEA',
            },
          ],
        },
      },
    });
  }

  // 10. Seed Attendance records for live analytics
  const sampleStats = [
    { idx: 0, watch: 92, focus: 95, tabs: 0, blurs: 0, dur: 2400 },
    { idx: 1, watch: 68, focus: 80, tabs: 1, blurs: 2, dur: 2100 },
    { idx: 2, watch: 34, focus: 55, tabs: 3, blurs: 3, dur: 1450 },
  ];
  for (const st of sampleStats) {
    const stu = students[st.idx].studentProfile!;
    await prisma.attendance.upsert({
      where: {
        classId_studentId: { classId: classSession.id, studentId: stu.id },
      },
      update: {},
      create: {
        classId: classSession.id,
        studentId: stu.id,
        watchPercentage: st.watch,
        watchedSeconds: st.watch * 4.2,
        videoTotalSeconds: 420,
        focusPercentage: st.focus,
        tabSwitchCount: st.tabs,
        windowBlurCount: st.blurs,
        durationSeconds: st.dur,
      },
    });
  }

  await prisma.auditLog.create({
    data: {
      actorId: adminUser.id,
      actorRole: 'ADMIN',
      action: 'SYSTEM_SEEDED',
      entityType: 'System',
      detailsJson: JSON.stringify({ note: 'Initial SPOT LMS seed completed' }),
    },
  });

  console.log('[Seed] Done! Demo credentials:');
  console.log('  Admin:   admin@spotlms.edu / Admin@12345');
  console.log('  Teacher: sharma@spotlms.edu / Teacher@12345');
  console.log('  Pending: pending.teacher@spotlms.edu / Teacher@12345 (cannot log in until approved)');
  console.log('  Student: UNI-2025-001 | aarav@student.spotlms.edu | Student@12345');
}

main()
  .catch((err) => {
    console.error('[Seed] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
