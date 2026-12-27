import { lookupBee } from "../src/data/bees.ts";
import { HttpError, type HiveCell, type HiveColor } from "./types.ts";

export const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
export const DEFAULT_BODY_TIMEOUT_MS = 10_000;

const HIVE_SIZES = new Set([25, 30, 35, 40, 45, 50]);
const MAX_VOTER_TOKEN_LENGTH = 256;

const COLOR_ALIASES: Record<string, HiveColor> = {
  red: "red",
  blue: "blue",
  colorless: "colorless",
  white: "colorless",
  none: "colorless",
  mixed: "mixed",
};

export interface HiveInput {
  name: string;
  note: string;
  author: string;
  size: number;
  cells: HiveCell[];
  targetCells: HiveCell[] | null;
}

/**
 * Canonical color rule (matches the client's matchesColor / computeHiveStats):
 * count Red / Blue bees among non-null cells (bee color from lookupBee; None or
 * unknown = colorless). tolerance = max(2, floor(size * 0.15)).
 * - colorless: red === 0 && blue === 0
 * - mixed: red + blue > 0 && |red - blue| <= tolerance
 * - red: red > blue; otherwise blue.
 * Accepted color filter values: red, blue, colorless (aliases: white, none), mixed.
 */
export function hiveColor(
  cells: readonly HiveCell[],
  size = cells.length,
): HiveColor {
  let red = 0;
  let blue = 0;
  for (const cell of cells) {
    if (!cell) continue;
    const color = lookupBee(cell.bee)?.color;
    if (color === "Red") red += 1;
    else if (color === "Blue") blue += 1;
  }
  if (red === 0 && blue === 0) return "colorless";
  const tolerance = Math.max(2, Math.floor(size * 0.15));
  if (Math.abs(red - blue) <= tolerance) return "mixed";
  return red > blue ? "red" : "blue";
}

/** Resolves a color filter alias with an own-property guard (no prototype keys). */
export function parseColorFilter(raw: string): HiveColor {
  const key = raw.toLowerCase();
  if (!Object.hasOwn(COLOR_ALIASES, key)) {
    throw new HttpError(400, "unknown color filter");
  }
  return COLOR_ALIASES[key];
}

export function parseRequiredInt(raw: string, field: string): number {
  if (!/^-?\d+$/.test(raw))
    throw new HttpError(400, field + " must be an integer");
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new HttpError(400, field + " must be an integer");
  }
  return value;
}

export function parseIntParam(
  raw: string | null,
  field: string,
): number | null {
  if (raw === null) return null;
  return parseRequiredInt(raw, field);
}

export function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "Invalid URL encoding");
  }
}

export function validateVoterToken(token: unknown): string {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_VOTER_TOKEN_LENGTH
  ) {
    throw new HttpError(
      400,
      "token must be a non-empty string of at most " +
        MAX_VOTER_TOKEN_LENGTH +
        " characters",
    );
  }
  return token;
}

export function validateVote(value: unknown): -1 | 0 | 1 {
  if (value !== 1 && value !== -1 && value !== 0)
    throw new HttpError(400, "vote must be 1, -1, or 0");
  return value;
}

function optionalString(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string")
    throw new HttpError(400, field + " must be a string");
  const trimmed = value.trim();
  if (trimmed.length > max)
    throw new HttpError(400, field + " must be at most " + max + " characters");
  return trimmed;
}

function validateCells(
  value: unknown,
  size: number,
  field: string,
): HiveCell[] {
  if (!Array.isArray(value) || value.length !== size) {
    throw new HttpError(
      400,
      field + " must be an array of exactly " + size + " cells",
    );
  }
  return value.map((raw, i): HiveCell => {
    if (raw === null) return null; // empty hive slot
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new HttpError(
        400,
        field + "[" + i + "] must be null or a cell object",
      );
    }
    const cell = raw as Record<string, unknown>;
    if (
      typeof cell.bee !== "string" ||
      cell.bee.length === 0 ||
      cell.bee.length > 40 ||
      !lookupBee(cell.bee)
    ) {
      throw new HttpError(400, field + "[" + i + "].bee is not a known bee id");
    }
    let gifted = false;
    if (cell.gifted !== undefined && cell.gifted !== null) {
      if (typeof cell.gifted !== "boolean") {
        throw new HttpError(
          400,
          field + "[" + i + "].gifted must be a boolean",
        );
      }
      gifted = cell.gifted;
    }
    let mutation: string | null = null;
    if (cell.mutation !== undefined && cell.mutation !== null) {
      if (typeof cell.mutation !== "string" || cell.mutation.length > 40) {
        throw new HttpError(
          400,
          field +
            "[" +
            i +
            "].mutation must be null or a string of at most 40 characters",
        );
      }
      const trimmed = cell.mutation.trim();
      mutation = trimmed.length > 0 ? trimmed : null;
    }
    return { bee: cell.bee, gifted, mutation };
  });
}

export function validateHiveInput(body: Record<string, unknown>): HiveInput {
  if (typeof body.name !== "string")
    throw new HttpError(400, "name must be a string");
  const name = body.name.trim();
  if (name.length < 1 || name.length > 80)
    throw new HttpError(400, "name must be 1..80 characters");
  const note = optionalString(body.note, "note", 1000);
  const author = optionalString(body.author, "author", 40);
  const size = body.size;
  if (typeof size !== "number" || !HIVE_SIZES.has(size)) {
    throw new HttpError(400, "size must be one of 25, 30, 35, 40, 45, 50");
  }
  const cells = validateCells(body.cells, size, "cells");
  const targetCells =
    body.targetCells === undefined || body.targetCells === null
      ? null
      : validateCells(body.targetCells, size, "targetCells");
  return { name, note, author, size, cells, targetCells };
}
