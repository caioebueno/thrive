import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly field?: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ErrorBody {
  error: { code: string; message: string; field?: string; [key: string]: unknown };
}

export function errorHandler(
  err: FastifyError | Error,
  req: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (err instanceof ApiError) {
    const body: ErrorBody = {
      error: { ...err.extra, code: err.code, message: err.message, field: err.field },
    };
    return reply.status(err.status).send(body);
  }

  if (err instanceof ZodError) {
    const first = err.issues[0];
    const body: ErrorBody = {
      error: {
        code: "validation_failed",
        message: first?.message ?? "Invalid request",
        field: first?.path.join("."),
      },
    };
    return reply.status(422).send(body);
  }

  const status = "statusCode" in err && typeof err.statusCode === "number" ? err.statusCode : 500;
  if (status >= 500) req.log.error({ err }, "unhandled error");
  const body: ErrorBody = {
    error: {
      code: status === 429 ? "rate_limited" : status >= 500 ? "internal_error" : "bad_request",
      message: status >= 500 ? "Something went wrong" : err.message,
    },
  };
  return reply.status(status).send(body);
}
