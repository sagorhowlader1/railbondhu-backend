import { badRequest } from "../../common/errors.js";
import { searchTrains } from "./service.js";
import { trainSearchQuerySchema } from "./validator.js";

export async function searchTrainsController(req, res, next) {
  try {
    const parsed = trainSearchQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).join(" ");
      return next(badRequest(message, "VALIDATION_ERROR"));
    }

    const { from, to, date } = parsed.data;
    const trains = await searchTrains({ from, to, date });

    return res.status(200).json({
      success: true,
      data: {
        journeyDate: date,
        trains,
      },
    });
  } catch (error) {
    return next(error);
  }
}
