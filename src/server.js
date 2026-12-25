import 'dotenv/config';
import app from './app.js';
import { testDatabaseConnection } from './config/db.js';

const PORT = Number(process.env.PORT || 5000);

async function startServer() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable is required.');
  }

  await testDatabaseConnection();
  app.listen(PORT, () => {
    console.log(
      `Premier Bank QR Studio backend running on http://localhost:${PORT} (MySQL: ${process.env.DB_NAME})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start backend server:', err.message);
  process.exit(1);
});
