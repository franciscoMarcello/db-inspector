import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { OverlayContainer } from '@angular/cdk/overlay';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../../services/auth.service';
import { ReportService } from '../../../../services/report.service';
import {
  AI_PENDING_POLL_MS,
  AiToolbarStatus,
  ReportsAiToolbarComponent,
} from './reports-ai-toolbar.component';

describe('ReportsAiToolbarComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers({ advanceTimeDelta: 1, shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let fixture: ComponentFixture<ReportsAiToolbarComponent>;
  let component: ReportsAiToolbarComponent;
  let service: MockedObject<ReportService>;
  let admin: boolean;

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function trigger(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector('button[aria-haspopup="menu"]')!;
  }

  function overlayText(): string {
    return TestBed.inject(OverlayContainer).getContainerElement().textContent ?? '';
  }

  beforeEach(async () => {
    admin = true;
    service = {
      getAiApprovalsPendingCount: vi.fn().mockName('ReportService.getAiApprovalsPendingCount'),
      downloadAiPackage: vi.fn().mockName('ReportService.downloadAiPackage'),
    } as unknown as MockedObject<ReportService>;
    service.getAiApprovalsPendingCount.mockReturnValue(of(0));

    await TestBed.configureTestingModule({
      imports: [ReportsAiToolbarComponent],
      providers: [
        { provide: ReportService, useValue: service },
        { provide: AuthService, useValue: { isAdmin: () => admin } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    }).compileComponents();
  });

  function create(): void {
    fixture = TestBed.createComponent(ReportsAiToolbarComponent);
    component = fixture.componentInstance;
  }

  it('nao mostra nada nem consulta pedidos para quem nao e admin', async () => {
    admin = false;
    create();
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(AI_PENDING_POLL_MS * 2);

    expect(text().trim()).toBe('');
    expect(service.getAiApprovalsPendingCount).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('mostra o botao IA para admin com o contador so quando ha pendentes', async () => {
    create();
    vi.spyOn(component, 'isPageVisible').mockReturnValue(true);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(trigger().textContent).toContain('IA');
    expect(trigger().textContent).not.toMatch(/\d/);
    expect(trigger().getAttribute('aria-label')).toBe('Recursos de IA');

    service.getAiApprovalsPendingCount.mockReturnValue(of(3));
    await vi.advanceTimersByTimeAsync(AI_PENDING_POLL_MS);
    fixture.detectChanges();

    expect(trigger().textContent).toContain('3');
    expect(trigger().getAttribute('aria-label')).toContain('3 pedidos aguardando decisão');
    fixture.destroy();
  });

  it('lista os quatro recursos de IA no menu', async () => {
    create();
    vi.spyOn(component, 'isPageVisible').mockReturnValue(false);
    fixture.detectChanges();

    trigger().click();
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);

    expect(overlayText()).toContain('Pedidos da IA');
    expect(overlayText()).toContain('Manual');
    expect(overlayText()).toContain('Tokens para IA');
    expect(overlayText()).toContain('Instruções para IA');
    fixture.destroy();
  });

  it('faz polling a cada 60 s so com a aba visivel e para no destroy', async () => {
    create();
    const visible = vi.spyOn(component, 'isPageVisible').mockReturnValue(true);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getAiApprovalsPendingCount).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(AI_PENDING_POLL_MS);
    expect(service.getAiApprovalsPendingCount).toHaveBeenCalledTimes(2);

    visible.mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(AI_PENDING_POLL_MS * 3);
    expect(service.getAiApprovalsPendingCount).toHaveBeenCalledTimes(2);

    visible.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(service.getAiApprovalsPendingCount).toHaveBeenCalledTimes(3);

    fixture.destroy();
    await vi.advanceTimersByTimeAsync(AI_PENDING_POLL_MS * 3);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(service.getAiApprovalsPendingCount).toHaveBeenCalledTimes(3);
  });

  it('mantem o ultimo contador quando a consulta falha', async () => {
    create();
    vi.spyOn(component, 'isPageVisible').mockReturnValue(true);
    service.getAiApprovalsPendingCount
      .mockReturnValueOnce(of(2))
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(AI_PENDING_POLL_MS);

    expect(component.pendingCount()).toBe(2);
    fixture.destroy();
  });

  it('baixa o pacote de instrucoes e informa a pagina', async () => {
    create();
    vi.spyOn(component, 'isPageVisible').mockReturnValue(false);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    const messages: AiToolbarStatus[] = [];
    component.statusMessage.subscribe((status) => messages.push(status));
    service.downloadAiPackage.mockReturnValue(of(new Blob(['PK'])));
    fixture.detectChanges();

    component.downloadPackage();

    expect(click).toHaveBeenCalledTimes(1);
    expect(messages[0].message).toContain('dbinspector-ia.zip');
    expect(component.downloadingPackage()).toBe(false);
    fixture.destroy();
  });

  it('informa falha ao baixar o pacote', async () => {
    create();
    vi.spyOn(component, 'isPageVisible').mockReturnValue(false);
    const messages: AiToolbarStatus[] = [];
    component.statusMessage.subscribe((status) => messages.push(status));
    service.downloadAiPackage.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: new Blob(['x']) })),
    );
    fixture.detectChanges();

    component.downloadPackage();

    expect(messages[0].message).toBe('Falha ao baixar as instruções para IA.');
    fixture.destroy();
  });

  it('atualiza o contador ao fechar os pedidos', async () => {
    create();
    vi.spyOn(component, 'isPageVisible').mockReturnValue(false);
    fixture.detectChanges();
    service.getAiApprovalsPendingCount.mockReturnValue(of(1));

    component.openApprovals();
    component.closeApprovals();

    expect(component.approvalsOpen()).toBe(false);
    expect(component.pendingCount()).toBe(1);
    fixture.destroy();
  });
});
