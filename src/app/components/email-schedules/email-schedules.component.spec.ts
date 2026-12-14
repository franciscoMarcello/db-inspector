import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { DbInspectorService } from '../../services/db-inspector.service';
import { EmailSchedulesComponent } from './email-schedules.component';

function create(permissions: string[] = [], admin = false) {
  TestBed.configureTestingModule({
    providers: [
      { provide: MatDialog, useValue: {} },
      { provide: DbInspectorService, useValue: { listEmailSchedules: () => of([]) } },
      {
        provide: AuthService,
        useValue: { isAdmin: () => admin, hasPermission: (p: string) => permissions.includes(p) },
      },
    ],
  });
  return TestBed.createComponent(EmailSchedulesComponent).componentInstance;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const schedule = (canReadExecutions: boolean | undefined) =>
  ({ id: '1', canReadExecutions }) as any;

describe('EmailSchedulesComponent historico', () => {
  it('mostra o historico somente quando o backend informa canReadExecutions true', () => {
    const c = create();
    expect(c.canSeeHistory(schedule(true))).toBe(true);
    expect(c.canSeeHistory(schedule(false))).toBe(false);
    expect(c.canSeeHistory(schedule(undefined))).toBe(false);
  });
});

describe('EmailSchedulesComponent permissoes', () => {
  it('escrita exige EMAIL_SCHEDULE_WRITE ou admin', () => {
    expect(create(['EMAIL_SCHEDULE_READ']).canWrite).toBe(false);
    TestBed.resetTestingModule();
    expect(create(['EMAIL_SCHEDULE_WRITE']).canWrite).toBe(true);
    TestBed.resetTestingModule();
    expect(create([], true).canWrite).toBe(true);
  });

  it('teste de e-mail exige EMAIL_TEST ou admin', () => {
    expect(create().canTest).toBe(false);
    TestBed.resetTestingModule();
    expect(create(['EMAIL_TEST']).canTest).toBe(true);
  });
});

describe('EmailSchedulesComponent status', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const map = (c: any, status: string) =>
    c.toUiSchedule({ id: '1', status, time: '08:00', days: [] });

  it('NONE vira "Sem gatilho", inativo (oferece Ativar) e nunca "Ativo"', () => {
    const c = create();
    const s = map(c, 'NONE');
    expect(s.active).toBe(false);
    expect(c.statusLabel(s)).toBe('Sem gatilho');
  });

  it('NORMAL continua ativo e PAUSED continua pausado', () => {
    const c = create();
    expect(c.statusLabel(map(c, 'NORMAL'))).toBe('Ativo');
    expect(c.statusLabel(map(c, 'PAUSED'))).toBe('Pausado');
  });
});
