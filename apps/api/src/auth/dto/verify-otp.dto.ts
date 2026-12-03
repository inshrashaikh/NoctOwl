import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Length, Matches, MaxLength } from 'class-validator';
import { E164_PHONE_REGEX, normalizePhoneInput } from '../phone.util';

export class VerifyOtpDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizePhoneInput(value) : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(E164_PHONE_REGEX, {
    message: 'phone must be a valid E.164 phone number (e.g. +15551234567)',
  })
  phone!: string;

  @IsString()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'otp must be a 6-digit numeric code' })
  otp!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  requestId!: string;
}
