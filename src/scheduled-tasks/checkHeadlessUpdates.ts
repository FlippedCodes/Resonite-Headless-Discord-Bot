import { ScheduledTask } from '@sapphire/plugin-scheduled-tasks';

export class checkHeadlessUpdates extends ScheduledTask {
  public constructor(context: ScheduledTask.LoaderContext, options: ScheduledTask.Options) {
    super(context, {
      ...options,
      interval: 60_000 * 30, // 30 mins
    });
  }

  public async run() {
    // TODO: Check steam for new version and compare with headlesses that have auto-updating enabled
  }
}

declare module '@sapphire/plugin-scheduled-tasks' {
  interface ScheduledTasks {
    interval: never;
  }
}
