import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import fs from 'node:fs';

// Security unit test runner verifying the Dirty Dozen adversarial payloads against firestore.rules
export async function runSecurityTests() {
  const testEnv = await initializeTestEnvironment({
    projectId: 'peak-wording-x6t0w',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  const student = testEnv.authenticatedContext('student_1', {
    email: 'student@example.com',
    email_verified: true,
  });
  const unverifiedAdmin = testEnv.authenticatedContext('spoof_admin', {
    email: 'nguyentrunghieu672007@gmail.com',
    email_verified: false,
  });
  const anon = testEnv.unauthenticatedContext();

  // Dirty Dozen checks
  await assertFails(anon.firestore().doc('exams/e1').get());
  await assertFails(student.firestore().doc('exams/e1').set({ title: 'Fake' }));
  await assertFails(unverifiedAdmin.firestore().doc('exams/e1').set({ title: 'Spoof' }));
  await assertFails(student.firestore().collection('exams').get());
  await assertFails(student.firestore().doc('users/student_1').set({ uid: 'student_1', isAdmin: true }));
  await assertFails(student.firestore().doc('users/other_uid/private/profile').get());
  await assertFails(student.firestore().doc('users/other_uid/attempts/a1').get());
  await assertFails(student.firestore().doc(`users/student_1/attempts/${'a'.repeat(200)}`).get());
  await assertFails(student.firestore().doc('users/student_1/attempts/a1').set({ ownerId: 'other_uid' }));
  await assertFails(student.firestore().doc('classrooms/c1/members/student_1').set({ studentUid: 'student_1' }));
  await assertFails(student.firestore().doc('classrooms/c1/assignments/a1').get());
  await assertFails(student.firestore().collection('classCodes').get());

  await testEnv.cleanup();
}
