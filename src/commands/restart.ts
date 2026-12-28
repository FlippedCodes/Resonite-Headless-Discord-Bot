import { Command } from '@sapphire/framework';
import {
  ActionRowBuilder,
  bold,
  ButtonBuilder,
  ButtonStyle,
  CommandInteraction,
  ComponentType,
  EmbedBuilder,
  GuildMember,
  inlineCode,
  InteractionContextType,
  MessageFlags,
  type Interaction,
} from 'discord.js';
import { get, restart } from '../lib/docker';
import { commandLog } from '../lib/discordLogging';
import { logType, type container } from '../types';
import { getActiveSessions } from '../lib/resoniteCli';

async function handleRestart(
  containerId: string,
  interaction: Command.ChatInputCommandInteraction,
  container: container
) {
  const restartReplyRaw = await restart(containerId);
  if (!(restartReplyRaw.ok && restartReplyRaw.status === 204)) {
    const err = `Restart Failed!\nStatus-Code: ${restartReplyRaw.status}`;
    commandLog(logType.error, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
    return interaction.editReply(err);
  }
  commandLog(
    logType.success,
    container.Labels.discordBotLogChannel,
    interaction,
    'Restart issued.',
    container.Labels['com.docker.compose.project']
  );
  return interaction.editReply(`Restart issued!\nPlease wait for headless restart...`);
}

export class RestartCommand extends Command {
  public constructor(context: Command.LoaderContext, options: Command.Options) {
    super(context, {
      ...options,
      description: 'Gracefully restarts the headless Docker container.',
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
              .setDescription('Which headless do you want to restart?')
              .setAutocomplete(true)
              .setRequired(true)
          ),
      { idHints: ['1421507374233161748', '1432161106373378223'] }
    );
  }

  public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
    //#region data + perms
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // const forceRestart = interaction.options.getString('force', false);
    const containerId = interaction.options.getString('headlessname', true);
    const containerAll = await get(containerId);
    const container = containerAll[0];
    if (!container) return interaction.editReply(`Restart Failed!\nLost container reference.`);
    if (container.Labels.discordBotAccessRole) {
      const guildMember = interaction.member as GuildMember;
      if (!guildMember.roles.cache.has(container.Labels.discordBotAccessRole)) {
        commandLog(logType.failed, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
        return interaction.editReply(
          `Restart Failed!\nYou don't have permissions on that headless.`
        );
      }
    }
    //#endregion

    //#region check sessions
    const activeSessions = await getActiveSessions(containerId);
    // if session cant be fetched assume headless is not responding to "worlds" command
    if (!activeSessions.successful || activeSessions.worlds?.length === 0)
      return handleRestart(containerId, interaction, container);
    // -1 to not count the headless
    const totalUsers = activeSessions.worlds
      ?.map((world) => world.users - 1)
      .reduce((previousCount, currentCount) => previousCount + currentCount);
    if (!totalUsers || totalUsers === 0) return handleRestart(containerId, interaction, container);
    //#endregion

    //#region ask user for restart
    const restartButtons = new ActionRowBuilder().addComponents([
      new ButtonBuilder()
        .setCustomId('planrestart')
        .setEmoji('⏰')
        .setLabel('Restart when empty')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('restart')
        .setEmoji('🔁')
        .setLabel('Restart Anyways')
        .setStyle(ButtonStyle.Danger),
    ]) as ActionRowBuilder<ButtonBuilder>;
    const confirmMessage = await interaction.editReply({
      content: `There is still ${inlineCode(totalUsers.toString())} user${totalUsers === 1 ? '' : 's'} on this headless! Restart anyway? ⚠️\n-# 10 second timeout.`,
      components: [restartButtons],
    });

    const buttonCollector = confirmMessage.createMessageComponentCollector({ time: 10_000 });
    buttonCollector.once('collect', async (used) => {
      buttonCollector.stop();
      used.deferUpdate();
      switch (used.customId) {
        case 'restart':
          interaction.editReply({
            content: 'Restarting headless...',
            components: [],
          });
          return handleRestart(containerId, interaction, container);
        case 'planrestart':
          commandLog(logType.scheduled, container.Labels.discordBotLogChannel, interaction, null, container.Labels['com.docker.compose.project']);
          interaction.editReply({
            content: 'Restart planned!',
            components: [],
          });
          return this.container.tasks.create({
            name: 'restartHeadless',
            payload: { containerId, container },
          });
        default:
          interaction.editReply({
            content: 'Unknown button option.',
            components: [],
          });
          break;
      }
    });
    buttonCollector.once('end', async (collected) => {
      if (collected.size !== 0) return;
      interaction.editReply({
        content: `Headless did ${bold('not')} restart.\n-# There are still users on the headless.`,
        components: [],
      });
    });
    //#endregion
  }
}
