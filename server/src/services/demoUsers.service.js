import { User } from '../models/User.js';
import { hashPassword } from './auth.service.js';

// Creates the demo accounts listed in the README so reviewers can log in on the live site.
// Runs at startup, only for accounts whose email and password are set in environment variables.
//
// This is the only way an admin account is created: signup always creates fans.
// The upsert also resets the name, password and role each time the server starts. So if a
// stranger signed up with the admin email first, they are locked out, not made an admin.
export async function ensureDemoUsers(accounts) {
  for (const { name, email, password, role } of accounts) {
    const passwordHash = await hashPassword(password);
    await User.updateOne(
      { email },
      { $set: { name, passwordHash, role } },
      { upsert: true, runValidators: true },
    );
  }
}
