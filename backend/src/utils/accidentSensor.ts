import { env } from "../config/env.js";
import { ApiError } from "../lib/apiResponse.js";

export type AccidentSensorInput = {
  accelXMs2?: number;
  accelYMs2?: number;
  accelZMs2?: number;
  gyroXDps?: number;
  gyroYDps?: number;
  gyroZDps?: number;
};

export type AccidentSensorReading =
  | { present: false }
  | { present: true; impact: boolean; accelMs2: number | null; gyroDps: number | null };

function axis(value: number | undefined, label: string) {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value)) throw new ApiError(`${label} must be a finite number`, 422);
  return value;
}

function magnitude(values: number[]) {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
}

/** GPS-only readings return present: false. Sensor axes must arrive as a complete set. */
export function evaluateAccidentSensors(input: AccidentSensorInput): AccidentSensorReading {
  const accel = [
    axis(input.accelXMs2, "accelXMs2"),
    axis(input.accelYMs2, "accelYMs2"),
    axis(input.accelZMs2, "accelZMs2"),
  ];
  const gyro = [
    axis(input.gyroXDps, "gyroXDps"),
    axis(input.gyroYDps, "gyroYDps"),
    axis(input.gyroZDps, "gyroZDps"),
  ];
  const accelCount = accel.filter((value) => value !== undefined).length;
  const gyroCount = gyro.filter((value) => value !== undefined).length;
  if (accelCount > 0 && accelCount < 3) {
    throw new ApiError("Accelerometer readings require accelXMs2, accelYMs2, and accelZMs2", 422);
  }
  if (gyroCount > 0 && gyroCount < 3) {
    throw new ApiError("Gyroscope readings require gyroXDps, gyroYDps, and gyroZDps", 422);
  }
  if (accelCount === 0 && gyroCount === 0) return { present: false };

  const accelMs2 = accelCount === 3 ? magnitude(accel as number[]) : null;
  const gyroDps = gyroCount === 3 ? magnitude(gyro as number[]) : null;
  const impact = (accelMs2 != null && accelMs2 >= env.ACCIDENT_IMPACT_MPS2)
    || (gyroDps != null && gyroDps >= env.ACCIDENT_GYRO_DPS);
  return { present: true, impact, accelMs2, gyroDps };
}
