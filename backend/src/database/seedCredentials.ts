/**
 * Development seed credentials (src/database/seed.ts). All passwords are >= 8 characters.
 * Never use these in production.
 */
export const SEED_PASSWORDS = {
  president: 'President123!', // president@oltubelediyesi.gov.tr
  admin: 'Admin123!', // admin@oltubelediyesi.gov.tr
  supervisor: 'Supervisor123!', // supervisor@oltubelediyesi.gov.tr
  operator: 'Operator123!', // ahmet.yilmaz@ / fatma.kaya@oltubelediyesi.gov.tr
  messenger: 'Messenger123!', // messenger@oltubelediyesi.gov.tr
  depo: 'Depo123!', // depo@oltubelediyesi.gov.tr
  user: 'User123!', // all additional seeded users
} as const;
