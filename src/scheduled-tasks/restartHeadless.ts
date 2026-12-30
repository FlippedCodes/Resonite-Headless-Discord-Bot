import { ScheduledTask } from '@sapphire/plugin-scheduled-tasks';
import { commandLog } from '../lib/discordLogging';
import { logType, type container } from '../types';
import { restart } from '../lib/docker';
import { getActiveSessions } from '../lib/resoniteCli';

const scheduledHeadless: string[] = [];

export class restartHeadless extends ScheduledTask {
  public constructor(context: ScheduledTask.LoaderContext, options: ScheduledTask.Options) {
    super(context, options);
  }

  public async run(payload: { containerId: string; container: container, retry?: boolean }) {
    //#region restart
    async function handleRestart(containerId: string, container: container) {
      const restartReplyRaw = await restart(containerId);

      // remove scheduled restart
      const index = scheduledHeadless.indexOf(containerId);
      if (index !== -1) scheduledHeadless.splice(index, 1);

      if (!(restartReplyRaw.ok && restartReplyRaw.status === 204)) {
        const err = `Restart Failed!\nStatus-Code: ${restartReplyRaw.status}`;
        return commandLog(
          logType.error,
          container.Labels.discordBotLogChannel,
          undefined,
          err,
          container.Labels['com.docker.compose.project']
        );
      }
      return commandLog(
        logType.success,
        container.Labels.discordBotLogChannel,
        undefined,
        'Automatic restart issued.',
        container.Labels['com.docker.compose.project']
      );
    }
    //#endregion

    const { containerId, container, retry } = payload;

    // make sure the headless restart is only scheduled once
    if (!retry) {
      if (scheduledHeadless.find((e) => e === containerId))
        return commandLog(
          logType.error,
          container.Labels.discordBotLogChannel,
          undefined,
          'Automatic restart already issued.',
          container.Labels['com.docker.compose.project']
        );
      scheduledHeadless.push(containerId);
    }

    //#region check sessions
    const activeSessions = await getActiveSessions(containerId);
    // if session cant be fetched assume headless is not responding to "worlds" command
    if (!activeSessions.successful || activeSessions.worlds?.length === 0)
      return handleRestart(containerId, container);
    // -1 to not count the headless
    const totalUsers = activeSessions.worlds
      ?.map((world) => world.users - 1)
      .reduce((previousCount, currentCount) => previousCount + currentCount);
    if (!totalUsers || totalUsers === 0) return handleRestart(containerId, container);
    //#endregion

    //#region timeout
    this.container.tasks.create(
      { name: 'restartHeadless', payload: { containerId, container, retry: true } },
      process.env.NODE_ENV === 'development' ? 60_000 * 3 : 60_000 * 10
    );
    //#endregion
  }
}

declare module '@sapphire/plugin-scheduled-tasks' {
  interface ScheduledTasks {
    restartHeadless: {
      containerId: string;
      container: container;
      retry?: boolean;
    };
  }
}
