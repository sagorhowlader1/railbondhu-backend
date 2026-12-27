process.env.NODE_ENV = "test";
process.env.PORT = "4000";
process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/railbondhu_test?schema=public";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-characters-long";
process.env.BETTER_AUTH_URL = "http://localhost:4000";
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.PAYMENT_MODE = "sandbox";
