import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { E164_PHONE_REGEX, normalizePhoneInput } from '../phone.util';

export class RequestOtpDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizePhoneInput(value) : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(E164_PHONE_REGEX, {
    message: 'phone must be a valid E.164 phone number (e.g. +15551234567)',
  })
  phone!: string;
}
