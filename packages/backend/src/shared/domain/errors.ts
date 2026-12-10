export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export const missing = (message = 'Ficha não encontrada.'): AppError =>
  new AppError(404, 'not_found', message);

export const conflict = (
  message = 'A ficha mudou em outra aba ou dispositivo. Sua edição foi preservada.'
): AppError => new AppError(409, 'conflict', message);
