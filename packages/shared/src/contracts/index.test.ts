import { describe, expect, it } from 'vitest';
import { createCourseSchema, updateCourseSchema } from './index';

describe('course schemas', () => {
  it('fills in an empty description when creating', () => {
    expect(createCourseSchema.parse({ title: 'Video', summary: 'About it' }).description).toBe('');
  });

  // A default filled in here would be written over the stored value: publishing a
  // course would wipe its description.
  it('leaves out what an edit did not mention', () => {
    expect(updateCourseSchema.parse({ status: 'PUBLISHED' })).toEqual({ status: 'PUBLISHED' });
  });
});
