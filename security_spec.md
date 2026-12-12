# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity & PII Isolation**: User email PII lives exclusively in `/users/{uid}/private/profile` and is readable/writable only by `uid` or verified admin.
2. **Official Exam Integrity**: Global `/exams/{examId}` and `/exams/{examId}/questions/{questionId}` can only be created, modified, or deleted by verified admins (`isAdmin()`). Students can only read `published` exams and their questions.
3. **Personal Practice Exams**: Any signed-in verified user can create/manage their own practice exams under `/users/{uid}/personalExams/{examId}` and its `questions` subcollection.
4. **Question Form Integrity**: Every `ExamQuestion` must strictly enforce `part in ['I', 'II', 'III']`, `type in ['mcq', 'true_false', 'short_answer']`, bounded `stem` (`1..6000`), bounded `imageUrl` (`<= 350000`), bounded `options` (`<= 4`), and bounded `statements` (`<= 4`).
5. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.
6. **Immutable Ownership & Attempts**: `ownerId` and `authorId` cannot be spoofed on create or mutated on update. Completed `ExamAttempt` and `ClassSubmission` records cannot be altered by students after creation.
7. **Classroom Isolation & Approval Integrity**: Only admins/teachers can create classrooms, generate `/classCodes/{code}`, approve join requests, add email invites, or assign exams to a classroom. Students cannot list `/classrooms`, cannot self-approve `/joinRequests`, and can only read `/classrooms/{classId}/assignments` after being approved in `/classrooms/{classId}/members/{uid}`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read of `/exams/e1`**: `auth: null` -> DENIED.
2. **Non-admin creating official `/exams/e1`**: `auth: student` -> DENIED.
3. **Unverified email spoofing admin**: `auth: { email: 'nguyentrunghieu672007@gmail.com', email_verified: false }` -> DENIED.
4. **Student listing draft official exams**: `list /exams` without `status == 'published'` -> DENIED.
5. **Shadow field injection on `/users/{uid}`**: adding `{ isAdmin: true }` -> DENIED by `hasOnly(...)`.
6. **Reading another user's private PII `/users/other/private/profile`**: -> DENIED.
7. **Reading another user's `/users/other/attempts/a1`**: -> DENIED.
8. **ID Poisoning on `/exams/<1500-char-id>`**: -> DENIED by `isValidId()`.
9. **Spoofing `ownerId` in `/users/{uid}/attempts/a1`**: `{ ownerId: 'other_uid', ... }` -> DENIED.
10. **Forging client timestamp on create**: `{ createdAt: Timestamp.fromMillis(1000) }` -> DENIED (`!= request.time`).
11. **Mutating completed attempt score**: `update /users/{uid}/attempts/a1 { score: 10 }` -> DENIED.
12. **Unbounded image blob / string poisoning in question**: `{ imageUrl: 'x'.repeat(500000) }` -> DENIED.
13. **Student creating a fake classroom or self-enrolling without approval/invite**: `set /classrooms/c1/members/student_1` -> DENIED.
14. **Non-member reading `/classrooms/c1/assignments/a1`**: -> DENIED.
