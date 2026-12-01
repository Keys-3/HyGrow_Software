import { passwordResetEmail } from '../services/transactionalEmails.js';

process.stdout.write(passwordResetEmail().html + '\n');
