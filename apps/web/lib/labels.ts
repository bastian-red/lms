import type { CourseStatus, EnrollmentStatus } from '@lms/shared/client';

export const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
};

export const ENROLLMENT_STATUS_LABEL: Record<EnrollmentStatus, string> = {
  ACTIVE: 'Active',
  REVOKED: 'Revoked',
  COMPLETED: 'Completed',
};
