import { ToolArgError } from './errors.js';

// Tiny argument validators (no schema library needed for 8 small tools).
export function requireEnum(args, name, allowed, { optional = false } = {}) {
  const value = args[name];
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    throw new ToolArgError(`"${name}" is required (one of: ${allowed.join(', ')})`);
  }
  if (typeof value !== 'string' || !allowed.includes(value.trim().toLowerCase())) {
    throw new ToolArgError(`"${name}" must be one of: ${allowed.join(', ')}`);
  }
  return value.trim().toLowerCase();
}

export function requireNumber(args, name, { min, max }) {
  const value = args[name];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ToolArgError(`"${name}" must be a number between ${min} and ${max}`);
  }
  return value;
}

export function requireInteger(args, name, { min, max, optional = false, fallback }) {
  const value = args[name];
  if (value === undefined || value === null) {
    if (optional) return fallback;
    throw new ToolArgError(`"${name}" is required`);
  }
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ToolArgError(`"${name}" must be a whole number between ${min} and ${max}`);
  }
  return value;
}

export function requireText(args, name, { max = 80, optional = false } = {}) {
  const value = args[name];
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    throw new ToolArgError(`"${name}" is required`);
  }
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw new ToolArgError(`"${name}" must be text of at most ${max} characters`);
  }
  return value.trim();
}
