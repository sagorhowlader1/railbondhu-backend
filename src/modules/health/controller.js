export const healthHandler = (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "railbondhu-api",
    version: "0.1.0",
    environment: process.env.NODE_ENV,
  });
};