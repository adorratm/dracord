import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/** Mağaza incelemesi / demo hesabı — yalnız REVIEW_LOGIN_EMAILS listesindeki hesaplar */
export class PasswordLoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(200)
  password!: string;
}
