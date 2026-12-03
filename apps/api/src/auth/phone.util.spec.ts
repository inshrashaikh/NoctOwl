import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { maskPhone, normalizePhoneToE164 } from './phone.util';

describe('phone.util and OTP DTOs', () => {
  describe('normalizePhoneToE164', () => {
    it.each([
      ['+911234567890', '+911234567890'],
      [' +1 (555) 123-4567 ', '+15551234567'],
      ['911234567890', '+911234567890'],
      ['00447911123456', '+447911123456'],
      ['+44.7911.123456', '+447911123456'],
    ])('normalizes %s to %s', (input, expected) => {
      expect(normalizePhoneToE164(input)).toBe(expected);
    });

    it.each([
      '',
      '   ',
      '123',
      '+0123456789',
      '0123456789',
      '+1234567890123456',
      'abc1234567',
      '+91-abc-1234',
    ])('rejects invalid phone %s', (input) => {
      expect(() => normalizePhoneToE164(input)).toThrow(BadRequestException);
    });

    it('rejects non-string phone values', () => {
      expect(() => normalizePhoneToE164(1234567890 as unknown as string)).toThrow(
        BadRequestException,
      );
    });
  });

  describe('maskPhone', () => {
    it('masks all digits except the last 4', () => {
      expect(maskPhone('+911234567890')).toBe('***7890');
      expect(maskPhone('123')).toBe('****');
    });
  });

  describe('DTO transformation and validation', () => {
    it('normalizes phone on RequestOtpDto', async () => {
      const dto = plainToInstance(RequestOtpDto, {
        phone: ' 001 (555) 234-5678 ',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.phone).toBe('+15552345678');
    });

    it('requires requestId and normalizes phone on VerifyOtpDto', async () => {
      const missingReq = plainToInstance(VerifyOtpDto, {
        phone: '+15552345678',
        otp: '123456',
      });
      const missingErrors = await validate(missingReq);
      expect(missingErrors.some((e) => e.property === 'requestId')).toBe(true);

      const valid = plainToInstance(VerifyOtpDto, {
        phone: '15552345678',
        otp: '123456',
        requestId: 'req-123',
      });
      const validErrors = await validate(valid);
      expect(validErrors).toHaveLength(0);
      expect(valid.phone).toBe('+15552345678');
    });
  });
});
