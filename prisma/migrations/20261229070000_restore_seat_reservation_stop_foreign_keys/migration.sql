-- Restore same-schedule stop integrity for seat reservations.

ALTER TABLE "SeatReservation"
ADD CONSTRAINT "SeatReservation_scheduleId_fromStopOrder_fkey"
FOREIGN KEY ("scheduleId", "fromStopOrder")
REFERENCES "TrainStop"("scheduleId", "stopOrder")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "SeatReservation"
ADD CONSTRAINT "SeatReservation_scheduleId_toStopOrder_fkey"
FOREIGN KEY ("scheduleId", "toStopOrder")
REFERENCES "TrainStop"("scheduleId", "stopOrder")
ON DELETE RESTRICT
ON UPDATE CASCADE;