// The fictional people in supabase/seed.sql, for development sign-in only.
export const FICTIONAL_PEOPLE = [
  { userId: '00000000-0000-4000-8000-000000000001', name: 'Dana Reyes', role: 'Church admin, Riverbend', needsSecondFactor: true },
  { userId: '00000000-0000-4000-8000-000000000002', name: 'Ben Okafor', role: 'First Impressions leader, Riverbend', needsSecondFactor: false },
  { userId: '00000000-0000-4000-8000-000000000003', name: 'Maria Lopez', role: 'Mentor, Riverbend', needsSecondFactor: false },
  { userId: '00000000-0000-4000-8000-000000000004', name: 'Jordan Hale', role: 'Volunteer, Riverbend', needsSecondFactor: false },
  { userId: '00000000-0000-4000-8000-000000000005', name: 'Elena Park', role: 'Church admin, Cedar Hill', needsSecondFactor: true },
  { userId: '00000000-0000-4000-8000-000000000006', name: 'Sam Ito', role: 'Volunteer at both churches', needsSecondFactor: false },
] as const;
