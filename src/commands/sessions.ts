import { Command } from '@sapphire/framework';
import {
  bold,
  EmbedBuilder,
  GuildMember,
  InteractionContextType,
  MessageFlags,
  type APIEmbedField,
  type RestOrArray,
} from 'discord.js';
import { getActiveSessions } from '../lib/resoniteCli';
import { get } from '../lib/docker';
import { commandLog } from '../lib/discordLogging';
import { logType } from '../types';

export class SessionsCommand extends Command {
  public constructor(context: Command.LoaderContext, options: Command.Options) {
    super(context, {
      ...options,
      description: 'Gets all open worlds on selected headless.',
    });
  }

  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand(
      (builder) =>
        builder
          .setName(this.name)
          .setDescription(this.description)
          .setContexts([InteractionContextType.Guild])
          .addStringOption((option) =>
            option
              .setName('headlessname')
              .setDescription('Which headless do you want to see the open worlds on?')
              .setAutocomplete(true)
              .setRequired(true)
          ),
      { idHints: ['1432110124419514509', '1432161109003210846'] }
    );
  }

  public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const containerId = interaction.options.getString('headlessname', true);
    const containerAll = await get(containerId);
    const container = containerAll[0];
    if (!container)
      return interaction.editReply(`Getting Worlds Failed!\nLost container reference.`);
    const guildMember = interaction.member as GuildMember;
    if (container.Labels.discordBotAccessRole) {
      if (!guildMember.roles.cache.has(container.Labels.discordBotAccessRole)) {
        commandLog(logType.failed, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
        return interaction.editReply(
          `Getting Worlds Failed!\nYou don't have permissions on that headless.`
        );
      }
    }

    const response = await getActiveSessions(containerId);
    if (!response.successful) {
      const err = `Getting Worlds Failed!\nResponse: ${response.response}`;
      commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, err, container.Labels['com.docker.compose.project']);
      await interaction.editReply(err);
      throw new Error(err);
    }
    if (!(response.worlds && response.worlds.length !== 0)) {
      commandLog(
        logType.error,
        container.Labels.discordBotLogChannel,
        interaction,
        'No open worlds.',
        container.Labels['com.docker.compose.project']
      );
      return interaction.editReply(
        'There are currently no open worlds.\nMaybe this headless is currently restarting?\n-# But this command also sometimes fails so try re-running it.'
      );
    }
    const prettyFields = response.worlds?.map((world) => {
      return {
        name: world.sessionName,
        value: `
${bold('Access Level')}: ${world.accessLevel}
${bold('Users')}: ${world.activeUsers} (${world.users - 1}) / ${world.maxUsers}
`,
      };
    }) as RestOrArray<APIEmbedField>;
    const embed = new EmbedBuilder()
      .addFields(...prettyFields)
      .setAuthor({ name: container.Names[0]!.replace('/', '') })
      .setTitle('Active Sessions')
      .setFooter({ text: 'Headless user is not counted.' });
    commandLog(logType.success, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
    return interaction.editReply({ embeds: [embed] });
  }
}
