import dotenv from 'dotenv';
import { createApiApp } from '../server/app.ts';

dotenv.config();

const app = createApiApp();
export default app;
