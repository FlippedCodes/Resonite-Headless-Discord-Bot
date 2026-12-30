import { ScheduledTask } from '@sapphire/plugin-scheduled-tasks';
import { exec as execDockerCommand, get } from '../lib/docker';
import { logType, type container } from '../types';
import { commandLog } from '../lib/discordLogging';

export class checkHeadlessUpdates extends ScheduledTask {
  public constructor(context: ScheduledTask.LoaderContext, options: ScheduledTask.Options) {
    super(context, {
      ...options,
      interval: 60_000 * 30, // 30 mins
    });
  }

  public async run() {
    const allContainers = (await get()) as container[];
    allContainers.forEach(async (container) => {
      // Check steam for new version
      const steamVersionRaw = await execDockerCommand(
        container.Id,
        `"\${STEAMCMDDIR}/steamcmd.sh" \
          +@sSteamCmdForcePlatformType windows \
          +force_install_dir \${STEAMAPPDIR} \
          +login \${STEAMLOGIN} \
          +app_license_request\${STEAMAPPID} \
          +app_info_print \${STEAMAPPID} \
          +quit \
        | grep -A 2 '"headless"' | grep buildid | grep  -o '[0-9:]*'`
      );

      // check manifest file, for build version
      const fileVersionRaw = await execDockerCommand(
        container.Id,
        `grep -A 2 '"headless"' \${STEAMAPPDIR}/steamapps/appmanifest_\${STEAMAPPID}.acf | grep buildid | grep  -o '[0-9:]*'`
      );

      const steamVersion = steamVersionRaw.response.split('\t')[1]?.replace('\n', '');
      const fileVersion = fileVersionRaw.response.split('\t')[1]?.replace('\n', '');
      if (Number.isNaN(steamVersion) || Number.isNaN(fileVersion)) return commandLog(
          logType.error,
          container.Labels.discordBotLogChannel,
          undefined,
          'Unable to get headless build version from steam api or manifest file.',
          container.Labels['com.docker.compose.project']
        );
      if (steamVersion === fileVersion) return;
      commandLog(logType.scheduled, container.Labels.discordBotLogChannel, undefined, 'Headless version out of date! Restarting.', container.Labels['com.docker.compose.project']);
      this.container.tasks.create({
        name: 'restartHeadless',
        payload: { containerId: container.Id, container },
      });
    });
  }
}

declare module '@sapphire/plugin-scheduled-tasks' {
  interface ScheduledTasks {
    interval: never;
  }
}
