import { BadRequestException } from '@nestjs/common';

export const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * Strips common formatting characters from a phone string and normalizes
 * international `00` prefixes or bare country+subscriber digits to `+` E.164.
 * Returns the original value unchanged when input is not a string so DTO
 * validators can report type errors cleanly.
 */
export function normalizePhoneInput(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('00')) {
    return `+${cleaned.slice(2)}`;
  }
  if (!cleaned.startsWith('+') && /^[1-9]\d{6,14}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned;
}

/**
 * Normalizes a phone number to strict E.164 format (`+<country><number>`)
 * or throws a BadRequestException if it is invalid.
 */
export function normalizePhoneToE164(phone: string): string {
  if (typeof phone !== 'string') {
    throw new BadRequestException('phone must be a valid E.164 phone number');
  }
  const normalized = normalizePhoneInput(phone);
  if (!E164_PHONE_REGEX.test(normalized)) {
    throw new BadRequestException(
      'phone must be a valid E.164 phone number (e.g. +15551234567)',
    );
  }
  return normalized;
}

/**
 * Masks a phone number for safe logging while keeping only the last 4 digits.
 */
export function maskPhone(phone: string): string {
  const digits = phone.trim();
  if (digits.length <= 4) {
    return '****';
  }
  return `***${digits.slice(-4)}`;
}
