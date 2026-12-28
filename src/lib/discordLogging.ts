import {
  Colors,
  EmbedBuilder,
  type ColorResolvable,
  type CommandInteraction,
  type GuildMember,
} from 'discord.js';
import { Command, container } from '@sapphire/framework';
import type { container as containerType } from '../types';
import { logType } from '../types';

// function to log who ran what command
export async function commandLog(
  successType: logType,
  channelId: containerType['Labels']['discordBotLogChannel'],
  interaction?: Command.ChatInputCommandInteraction,
  customMessage?: string | null,
  headlessName?: string | null
) {
  if (!channelId) return;
  const logChannel = await container.client.channels.fetch(channelId);
  if (!(logChannel && logChannel.isSendable()))
    return container.logger.error(
      interaction?.member
        ? `Unable to get the configured log channel ${channelId} for ${interaction.member.user.id} running ${interaction.commandName}.`
        : `Unable to get the configured log channel ${channelId} for an automation.`
    );
  let color: ColorResolvable;
  let description: string = interaction?.member
    ? `${interaction.member} (${interaction.member.user.id}) `
    : 'Automation ';
  switch (successType) {
    case logType.error: {
      description += `command request failed.`;
      color = Colors.Red;
      break;
    }
    case logType.failed: {
      description += `tried to run a command but doesn't have permissions.`;
      color = Colors.Orange;
      break;
    }
    case logType.success: {
      description += `successfully ran a command.`;
      color = Colors.Green;
      break;
    }
    case logType.scheduled: {
      description += `scheduled a task.`;
      color = Colors.Blue;
      break;
    }
    default: {
      description += `ran a command (Unknown successType).`;
      color = Colors.Default;
      container.logger.warn(
        'Something went wrong with calling the correct successType on the logger.',
        interaction?.commandName || ''
      );
      break;
    }
  }
  const embed = new EmbedBuilder()
    .setTitle(interaction?.commandName ? `/${interaction.commandName}` : 'Unknown command')
    .setDescription(description)
    .addFields(customMessage ? [{ name: 'Reason', value: customMessage }] : [])
    .addFields(headlessName ? [{ name: 'Headless', value: headlessName }] : [])
    .setColor(color)
    .setTimestamp();
  logChannel.send({ embeds: [embed] });
}
