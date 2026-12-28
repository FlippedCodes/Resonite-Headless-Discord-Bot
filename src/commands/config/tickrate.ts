import { Command } from '@kaname-png/plugin-subcommands-advanced';
import config from '../../../config.json';
import { GuildMember, inlineCode, MessageFlags } from 'discord.js';
import { setTickrate } from '../../lib/resoniteCli';
import { get } from '../../lib/docker';
import { commandLog } from '../../lib/discordLogging';
import { logType } from '../../types';
import { getConfig, writeConfig } from '../../lib/resoniteConfigFile';

export class TickrateCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, {
			...options,
			// preconditions: [],
			registerSubCommand: {
				parentCommandName: 'config',
				slashSubcommand: (builder) =>
          builder
            .setName('tickrate')
            .setDescription('Read or change the tickrate of all open worlds.')
            .addStringOption((option) =>
              option
                .setName('headlessname')
                .setDescription('Which headless do you want to change the tickrate on?')
                .setAutocomplete(true)
                .setRequired(true)
            )
            .addNumberOption((option) =>
              option
                .setName('tickrate')
                .setMaxValue(config.headless.global.tickrateRange.max)
                .setMinValue(config.headless.global.tickrateRange.min)
                .setDescription('What tickrate do you want to set the headless on?')
                .setRequired(false)
            ),
			},
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const containerId = interaction.options.getString('headlessname', true);
    const containerAll = await get(containerId);
    const container = containerAll[0];
    if (!container)
      return interaction.editReply(`Setting tickrate failed!\nLost container reference.`);
    if (container.Labels.discordBotAccessRole) {
      const guildMember = interaction.member as GuildMember;
      if (!guildMember.roles.cache.has(container.Labels.discordBotAccessRole)) {
        commandLog(logType.failed, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
        return interaction.editReply(
          `Setting tickrate failed!\nYou don't have permissions on that headless.`
        );
      }
    }
    const runningConfig = await getConfig(container);
    if (!(runningConfig.successful && runningConfig.contents)) {
      const err = `Getting tickrate failed!\nResponse: ${runningConfig.response}`;
      commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, err, container.Labels['com.docker.compose.project']);
      await interaction.editReply(err);
      throw new Error(err);
    }

    const tickrate = interaction.options.getNumber('tickrate', false);
    if (tickrate) {
      const response = await setTickrate(containerId, tickrate);
      if (!response.successful) {
        const err = `Setting tickrate failed!\nResponse: ${response.response}`;
        commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, err, container.Labels['com.docker.compose.project']);
        await interaction.editReply(err);
        throw new Error(err);
      }
      const confirmMessage = 'Tick Rate Set!';
      if (!response.response.includes(confirmMessage)) {
        const err =
          'Unable to confirm set tickrate.\nMaybe this headless is currently restarting? Please try again...';
        commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, err, container.Labels['com.docker.compose.project']);
        return interaction.editReply(err);
      }
      const reply = `Tickrate set from ${inlineCode(
        runningConfig.contents?.tickRate?.toString() || 'unknown'
      )} to ${inlineCode(tickrate.toString())}`;
      let newConfig = runningConfig.contents;
      newConfig.tickRate = tickrate;
      const configWriteStats = await writeConfig(container, newConfig);
      if (!configWriteStats?.successful) {
        const err = `Unable to write setting into static config! Tickrate might have been set tho.\nResponse: ${configWriteStats?.response}`;
        commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, err, container.Labels['com.docker.compose.project']);
        return interaction.editReply(err);
      }
      commandLog(logType.success, container.Labels.discordBotLogChannel, interaction, reply, container.Labels['com.docker.compose.project']);
      return interaction.editReply(reply);
    }
    const configuredTickrate = runningConfig.contents?.tickRate;
    if (configuredTickrate === undefined) {
      const err = 'Unable to find tickrate in config file.';
      commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, err, container.Labels['com.docker.compose.project']);
      return await interaction.editReply(err);
    }
    commandLog(logType.success, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
    return interaction.editReply(
      `The current Tickrate is ${inlineCode(configuredTickrate.toString())}`
    );
	}
}