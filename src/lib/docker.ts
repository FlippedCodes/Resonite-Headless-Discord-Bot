import { randomUUIDv7 } from 'bun';

import type { container, responseDefaultCommand, responseResoniteWorlds } from '../types';

const dockerEndpoint = 'http://localhost/v1.57/';
const unixEndpoint = '/var/run/docker.sock';

export async function get(containerId?: string) {
  const allContainersRaw = await fetch(
    `${dockerEndpoint}containers/json?${new URLSearchParams({ all: 'true' })}`,
    {
      method: 'GET',
      unix: unixEndpoint,
    }
  );
  const allContainers = (await allContainersRaw.json()) as container[];
  if (containerId) return allContainers.filter((container) => container.Id === containerId);
  return allContainers.filter((container) => container.Labels.discordBot === 'true');
}

export async function restart(containerId: string) {
  const responseRaw = await fetch(`${dockerEndpoint}containers/${containerId}/restart`, {
    method: 'POST',
    unix: unixEndpoint,
  });
  return responseRaw;
}

export async function attach(containerId: string, command: string, rerun: boolean = false) {
  let refId = randomUUIDv7();
  const date = new Date();

  // FIXME: This really has to be refactored and made more reliable
  const kickoff = `AUTOMATED COMMAND START - ${refId} - ${date}`;
  const streamSend = new ReadableStream({
    start(controller) {
      controller.enqueue(kickoff);
      controller.enqueue(command);
      controller.enqueue(`AUTOMATED COMMAND END - ${refId} - ${date}`);
      // unicode ctrl-key + q for escape sequence
      controller.enqueue('\u001bq');
      controller.close();
    },
  });
  const sendCommandResponse = await fetch(
    `${dockerEndpoint}containers/${containerId}/attach?${new URLSearchParams({
      detachKeys: 'ctrl-q',
      stream: 'true',
      stdin: 'true',
    })}`,
    {
      method: 'POST',
      unix: unixEndpoint,
      body: streamSend,
    }
  );
  if (!(sendCommandResponse.ok && sendCommandResponse.status === 200))
    return {
      successful: false,
      response: sendCommandResponse.statusText,
    } as responseResoniteWorlds;
  // timeout needed due to race condition with stream
  await new Promise((resolve) => setTimeout(resolve, 600));

  const logResponse = await fetch(
    `${dockerEndpoint}containers/${containerId}/logs?${new URLSearchParams({ stdout: 'true', tail: '70' })}`,
    {
      method: 'GET',
      unix: unixEndpoint,
    }
  );
  if (!(logResponse.ok && logResponse.status === 200 && logResponse.body !== null))
    return { successful: false, response: logResponse.statusText } as responseResoniteWorlds;
  let logRaw = (await logResponse.body.text()) || '';

  // FIXME: HACKHACK. needed as sometimes the first string os not sent or other shenanigans. stream to docker log needs to be made more reliable overall
  if (rerun) return { logRaw, refId } as responseResoniteWorlds;
  if (!logRaw.includes(kickoff)) {
    const returnRef = (await attach(containerId, command, true)) as {
      logRaw: string;
      refId: string;
    };
    logRaw = returnRef.logRaw;
    refId = returnRef.refId;
  }
  // HACKHACK end

  // cut to important content and strip ansi coloring
  const log = logRaw
    .split(refId)[1]
    ?.split(refId)[0]
    ?.replace(/\u001b\[[0-9;]*m/g, '');
  return { successful: true, response: log } as responseResoniteWorlds;
}

export async function exec(containerId: string, command: string) {
  const sendCommandResponse = await fetch(`${dockerEndpoint}containers/${containerId}/exec`, {
    method: 'POST',
    unix: unixEndpoint,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      AttachStderr: true,
      AttachStdin: false,
      AttachStdout: true,
      Cmd: ['bash', '-c', command],
      DetachKeys: 'ctrl-q',
      Tty: false,
    }),
  });

  const out = (await sendCommandResponse.json()) as { Id: string };
  const startRes = await fetch(`${dockerEndpoint}exec/${out.Id}/start`, {
    method: 'POST',
    unix: unixEndpoint,
    headers: { 'Content-Type': 'application/json' },
  });

  const output = await startRes.arrayBuffer();
  const decoder = new TextDecoder();
  const log = decoder.decode(output);

  return { successful: true, response: log } as responseDefaultCommand;
}
