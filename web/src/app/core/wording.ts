import type { Cause, IncidentEntry, Site, SiteState } from './models';

const DAY_MS = 24 * 60 * 60 * 1000;

const causes: Record<Exclude<Cause, 'http'>, string> = {
  dns: 'o nome do site não foi encontrado no DNS',
  tls: 'o certificado de segurança foi recusado',
  timeout: 'o site não respondeu em 10 segundos',
  connection: 'a conexão foi recusada ou caiu no meio',
  text: 'a página abriu sem o texto esperado',
  blocked: 'o endereço leva para uma rede interna',
};

export const describeCause = (cause: Cause | null, statusCode: number | null) =>
  cause === 'http' ? `código HTTP ${statusCode}` : cause ? causes[cause] : 'causa desconhecida';

export function describeState({ status, slow, cause, statusCode, lastDurationMs }: SiteState): string {
  if (status === 'new') return 'Esperando a primeira consulta';
  if (status === 'suspect') return 'Falhou uma vez, conferindo de novo';
  if (status === 'down') return `Fora do ar: ${describeCause(cause, statusCode)}`;
  return `${slow ? 'Lento' : 'No ar'}, ${responseTime(lastDurationMs ?? 0)}`;
}

export const responseTime = (ms: number) =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  const plural = days === 1 ? 'dia' : 'dias';
  return hours % 24 ? `${days} ${plural} e ${hours % 24} h` : `${days} ${plural}`;
}

export function percent(uptime: number | null): string {
  if (uptime === null) return 'sem dados';
  const floored = Math.floor(uptime * 10_000) / 100;
  return `${floored.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

export const everyText = (seconds: number) =>
  seconds < 60
    ? `A cada ${seconds} segundos`
    : seconds === 60
      ? 'A cada minuto'
      : `A cada ${seconds / 60} minutos`;

export function describeCertificate(expiresAt: string | null, now: number): string | null {
  if (!expiresAt) return null;
  const days = Math.floor((Date.parse(expiresAt) - now) / DAY_MS);
  if (days < 0) return 'Vencido';
  if (days === 0) return 'Vence hoje';
  return days === 1 ? 'Vence amanhã' : `Vence em ${days} dias`;
}

export function countDown(sites: Pick<Site, 'status'>[]): string {
  const down = sites.filter(({ status }) => status === 'down').length;
  if (down === 0)
    return sites.every(({ status }) => status === 'new')
      ? 'Primeira ronda a caminho'
      : 'Mar calmo, tudo no ar';
  return down === 1 ? '1 site fora do ar' : `${down} sites fora do ar`;
}

export function describeEntry({ kind, cause, statusCode }: IncidentEntry): string {
  switch (kind) {
    case 'failed':
      return `A consulta falhou: ${describeCause(cause, statusCode)}.`;
    case 'confirmed':
      return `Falhou de novo: ${describeCause(cause, statusCode)}. Queda confirmada.`;
    case 'cause':
      return `A causa mudou: ${describeCause(cause, statusCode)}.`;
    case 'recovered':
      return 'O site respondeu. Fim da queda.';
    case 'moved':
      return 'O endereço vigiado foi trocado e a contagem recomeçou.';
    case 'notified':
      return 'O webhook recebeu o aviso.';
    case 'gave_up':
      return 'O webhook não aceitou o aviso depois de 6 tentativas.';
  }
}
