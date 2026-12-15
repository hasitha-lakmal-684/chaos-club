import { z } from 'zod';

export const DisplayName = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(32, 'Name must be at most 32 characters')
  .regex(/^[\p{L}\p{N} _.'-]+$/u, 'Use letters, numbers, spaces and . _ \' -');

export const DevLoginRequest = z.object({ displayName: DisplayName }).strict();
export type DevLoginRequest = z.infer<typeof DevLoginRequest>;

export const Me = z.object({
  id: z.string(),
  displayName: z.string(),
  /** The admin: signs in with a password and (when the host turns it on) is the only one who creates games and events. */
  isAdmin: z.boolean(),
});
export type Me = z.infer<typeof Me>;

export const AuthConfig = z.object({
  devAuthEnabled: z.boolean(),
  /** Only the admin creates games and events; everyone else joins them. */
  adminOnlyCreate: z.boolean(),
});
export type AuthConfig = z.infer<typeof AuthConfig>;

export const AdminLoginRequest = z.object({ name: z.string().trim().min(1).max(32), password: z.string().min(1).max(200) }).strict();
export type AdminLoginRequest = z.infer<typeof AdminLoginRequest>;

export const ChangeAdminPasswordRequest = z
  .object({
    current: z.string().min(1).max(200),
    next: z.string().min(8, 'Use at least 8 characters').max(200),
  })
  .strict();
export type ChangeAdminPasswordRequest = z.infer<typeof ChangeAdminPasswordRequest>;

/** For the admin only: whether the default password is still in use. */
export interface AdminStatus {
  name: string;
  isDefault: boolean;
}
