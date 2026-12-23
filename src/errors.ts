export const EXIT = { ok: 0, internal: 1, usage: 2, needsUser: 3, bank: 4, partial: 5 } as const;

/** An error that is safe to show: fixed wording only, never raw text from a bank, a key or a token. */
export class CliError extends Error {
  code: string;
  exit: number;
  nextStep: string;
  constructor(code: string, exit: number, message: string, nextStep: string) {
    super(message);
    this.code = code;
    this.exit = exit;
    this.nextStep = nextStep;
  }
  toJSON() {
    return { code: this.code, message: this.message, next_step: this.nextStep };
  }
}

export const usage = (message: string, nextStep = "Run the command with --help to see how to use it.") => new CliError("wrong_usage", EXIT.usage, message, nextStep);
