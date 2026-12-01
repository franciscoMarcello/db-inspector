import {
  apiErrorMessage,
  buildComparisonPayload,
  buildSchedulePayload,
  EmailScheduleResult,
} from './email-schedule-dialog';

function result(overrides: Partial<EmailScheduleResult> = {}): EmailScheduleResult {
  return {
    source: 'SQL',
    frequency: 'WEEKLY',
    monthDay: 1,
    reportParams: {},
    sql: 'select 1',
    secondSql: 'select 1 from dummy',
    compareWithSap: true,
    comparisonKey: 'Chave',
    comparisonTolerances: {},
    comparisonTolerancePercents: {},
    comparisonColumns: [],
    comparisonIgnoreColumns: [],
    comparisonGroupBy: '',
    comparisonValueColumn: '',
    comparisonTopN: 10,
    sendOnlyIfDifferent: true,
    comparisonTitle: '',
    comparisonNote: '',
    to: 'dev@example.com',
    cc: '',
    subject: 'Alerta',
    message: '',
    reportId: '',
    attachPdf: false,
    pdfTitle: '',
    pdfSubtitle: '',
    pdfIncludeSummary: true,
    pdfMaxRows: 3000,
    attachXlsx: true,
    time: '08:00',
    days: ['mon'],
    ...overrides,
  };
}

describe('buildComparisonPayload', () => {
  it('omite listas e mapas vazios para nao sobrescrever o default do backend', () => {
    const payload = buildComparisonPayload(result());

    expect(payload.comparisonColumns).toBeUndefined();
    expect(payload.comparisonIgnoreColumns).toBeUndefined();
    expect(payload.comparisonTolerances).toBeUndefined();
    expect(payload.comparisonTolerancePercents).toBeUndefined();
    expect(payload.comparisonGroupBy).toBeUndefined();
    expect(payload.comparisonValueColumn).toBeUndefined();
    expect(payload.comparisonKey).toBe('Chave');
    expect(payload.comparisonTopN).toBe(10);
  });

  it('envia as opcoes de comparacao preenchidas', () => {
    const payload = buildComparisonPayload(
      result({
        comparisonColumns: ['Chave', 'Custo Total'],
        comparisonTolerances: { 'custo total': 0.02 },
        comparisonTolerancePercents: { 'custo total': 0.5 },
        comparisonGroupBy: 'Modelo',
        comparisonValueColumn: 'Custo Total',
        comparisonTopN: 0,
      }),
    );

    expect(payload.comparisonColumns).toEqual(['Chave', 'Custo Total']);
    expect(payload.comparisonTolerances).toEqual({ 'custo total': 0.02 });
    expect(payload.comparisonTolerancePercents).toEqual({ 'custo total': 0.5 });
    expect(payload.comparisonGroupBy).toBe('Modelo');
    expect(payload.comparisonValueColumn).toBe('Custo Total');
    expect(payload.comparisonTopN).toBe(0);
  });
});

describe('buildSchedulePayload', () => {
  it('SQL semanal envia sql, dias e os dois booleans de anexo', () => {
    const p = buildSchedulePayload(result());
    expect(p.source).toBe('SQL');
    expect(p.sql).toBe('select 1');
    expect(p.frequency).toBe('WEEKLY');
    expect(p.days).toEqual(['mon']);
    expect(p.monthDay).toBeUndefined();
    expect(p.reportId).toBeUndefined();
    expect(p.attachPdf).toBe(false);
    expect(p.attachXlsx).toBe(true);
  });

  it('attachXlsx false e attachPdf true vao explicitos', () => {
    const p = buildSchedulePayload(result({ attachPdf: true, attachXlsx: false }));
    expect(p.attachPdf).toBe(true);
    expect(p.attachXlsx).toBe(false);
    expect(p.pdfMaxRows).toBe(3000);
  });

  it('REPORT envia reportId e reportParams com tokens relativos, sem SQL nem comparacao', () => {
    const p = buildSchedulePayload(
      result({
        source: 'REPORT',
        reportId: 'r-1',
        reportParams: { inicio: '@inicio_mes_anterior', fim: '2026-12-01' },
        attachPdf: true,
        pdfTitle: 'ignorado',
      }),
    );
    expect(p.source).toBe('REPORT');
    expect(p.reportId).toBe('r-1');
    expect(p.reportParams).toEqual({ inicio: '@inicio_mes_anterior', fim: '2026-12-01' });
    expect(p.sql).toBeUndefined();
    expect(p.compareWithSap).toBeUndefined();
    expect(p.pdfTitle).toBeUndefined();
    expect(p.attachPdf).toBe(true);
    expect(p.attachXlsx).toBe(true);
  });

  it('mensal envia monthDay sem days; diaria nao envia nenhum dos dois', () => {
    const monthly = buildSchedulePayload(result({ frequency: 'MONTHLY', monthDay: 15 }));
    expect(monthly.frequency).toBe('MONTHLY');
    expect(monthly.monthDay).toBe(15);
    expect(monthly.days).toBeUndefined();
    expect(buildSchedulePayload(result({ frequency: 'MONTHLY', days: [] })).days).toBeUndefined();

    const daily = buildSchedulePayload(result({ frequency: 'DAILY' }));
    expect(daily.frequency).toBe('DAILY');
    expect(daily.days).toBeUndefined();
    expect(daily.monthDay).toBeUndefined();
  });

  it('envio imediato (sem horario) nao manda frequencia', () => {
    const p = buildSchedulePayload(result({ time: '' }));
    expect(p.time).toBeUndefined();
    expect(p.frequency).toBeUndefined();
    expect(p.days).toBeUndefined();
  });
});

describe('apiErrorMessage', () => {
  it('usa a mensagem do backend ou a padrao', () => {
    expect(apiErrorMessage({ error: { message: 'Dominio invalido' } }, 'x')).toBe(
      'Dominio invalido',
    );
    expect(apiErrorMessage({ error: {} }, 'padrao')).toBe('padrao');
    expect(apiErrorMessage(null, 'padrao')).toBe('padrao');
  });
});
