// BullMQ worker for queue "setup": prepares the account after the budget step.
// TODO: create Worker("setup", processor, { connection })
// TODO: processor: build first-day plan with Anthropic, then set User.step = "ready" and email the user via Resend
export const SETUP_QUEUE = "setup";

export interface SetupJob {
  userId: string;
}
