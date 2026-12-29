import { Command } from '@kaname-png/plugin-subcommands-advanced';
import {
  EmbedBuilder,
  GuildMember,
  inlineCode,
  MessageFlags,
  type APIEmbedField,
  type RestOrArray,
} from 'discord.js';
import { get } from '../../lib/docker';
import { commandLog } from '../../lib/discordLogging';
import { logType } from '../../types';
import { getConfig, writeConfig } from '../../lib/resoniteConfigFile';
import { codeBlock } from '@sapphire/utilities';
import { getWorlds } from '../../lib/discordGetResoniteWorldList';

export class WorldCommand extends Command {
  public constructor(context: Command.LoaderContext, options: Command.Options) {
    super(context, {
      ...options,
      // preconditions: [],
      registerSubCommand: {
        parentCommandName: 'config',
        slashSubcommand: (builder) =>
          builder
            .setName('world')
            .setDescription('Change a session world.')
            .addStringOption((option) =>
              option
                .setName('headlessname')
                .setDescription('Which headless you are referring to?')
                .setAutocomplete(true)
                .setRequired(true)
            )
            .addStringOption((option) =>
              option
                .setName('sessionname')
                .setDescription('What session do you want to edit or see more details of?')
                .setAutocomplete(true)
                .setRequired(true)
            )
            .addStringOption((option) =>
              option
                .setName('worldname')
                .setDescription('What world do you want to use?')
                .setAutocomplete(true)
                .setRequired(true)
            ),
      },
    });
  }

  public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
    //#region get container
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const containerId = interaction.options.getString('headlessname', true);
    const containerAll = await get(containerId);
    const container = containerAll[0];
    if (!container)
      return interaction.editReply(`Session settings failed!\nLost container reference.`);
    if (container.Labels.discordBotAccessRole) {
      const guildMember = interaction.member as GuildMember;
      if (!guildMember.roles.cache.has(container.Labels.discordBotAccessRole)) {
        commandLog(
          logType.failed,
          container.Labels.discordBotLogChannel,
          interaction,
          null,
          container.Labels['com.docker.compose.project']
        );
        return interaction.editReply(
          `Session settings failed!\nYou don't have permissions on that headless.`
        );
      }
    }
    //#endregion

    //#region get world list
    const worldList = await getWorlds(container, interaction);
    if (!(worldList.successful && worldList.contents)) {
      const err = `Getting world list failed!\nResponse: ${worldList.response}`;
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        err,
        container.Labels['com.docker.compose.project']
      );
      await interaction.editReply(err);
      throw new Error(err);
    }
    //#endregion

    //#region get headless config
    const runningConfig = await getConfig(container);
    if (!(runningConfig.successful && runningConfig.contents)) {
      const err = `Getting session failed!\nResponse: ${runningConfig.response}`;
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        err,
        container.Labels['com.docker.compose.project']
      );
      await interaction.editReply(err);
      throw new Error(err);
    }
    //#endregion

    //#region get world
    const customSessionId = interaction.options.getString('sessionname', true);
    const worldSettings = runningConfig.contents.startWorlds
      ?.filter((world) => world?.customSessionId)
      .find((world) => world?.customSessionId === customSessionId);
    if (!(worldSettings && worldSettings.isEnabled === true)) {
      const err = `Getting world config failed!\nLost config reference.`;
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        err,
        container.Labels['com.docker.compose.project']
      );
      await interaction.editReply(err);
      throw new Error(err);
    }
    //#endregion

    //#region set world
    const worldname = interaction.options.getString('worldname', true);
    const selectedWorld = worldList.contents.find((world) => world.resoniteRecord === worldname);
    if (!(selectedWorld && selectedWorld.disabled === false)) {
      const err = `Getting world config failed!\nLost config reference.`;
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        err,
        container.Labels['com.docker.compose.project']
      );
      await interaction.editReply(err);
      throw new Error(err);
    }
    const newConfig = runningConfig.contents;
    if (worldSettings.loadWorldURL === selectedWorld.resoniteRecord) {
      const err = `Applying new world failed!\nThis session already uses this world.`;
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        err,
        container.Labels['com.docker.compose.project']
      );
      return interaction.editReply(err);
    }
    // update world url
    worldSettings.loadWorldURL = selectedWorld.resoniteRecord;
    // gets array index of startWorlds, so update it with the new world data.
    const sessionIndex = newConfig.startWorlds?.findIndex(
      (session) => session?.customSessionId === customSessionId
    );
    if (!(sessionIndex !== undefined && sessionIndex !== -1 && newConfig.startWorlds)) {
      const err = `Applying new world failed!\nUnable to get startWorlds array index.`;
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        err,
        container.Labels['com.docker.compose.project']
      );
      await interaction.editReply(err);
      throw new Error(err);
    }
    newConfig.startWorlds[sessionIndex] = worldSettings;
    writeConfig(container, newConfig);
    commandLog(
      logType.success,
      container.Labels.discordBotLogChannel,
      interaction,
      null,
      container.Labels['com.docker.compose.project']
    );

    this.container.tasks.create({ name: 'restartHeadless', payload: { containerId, container } });
    commandLog(
      logType.scheduled,
      container.Labels.discordBotLogChannel,
      interaction,
      'Restart scheduled.',
      container.Labels['com.docker.compose.project']
    );
    return interaction.editReply(`Updated session
> "${worldSettings.sessionName}" (${inlineCode(customSessionId)})
with world
> "${selectedWorld.displayName}" (${inlineCode(selectedWorld.resoniteRecord || 'noRecord')}).
-# A Headless restart has been scheduled.`);
    //#endregion
  }
}
