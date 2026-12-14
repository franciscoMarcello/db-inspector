import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DbInspectorService } from './db-inspector.service';

describe('DbInspectorService.listEmailScheduleExecutions', () => {
  it('chama o endpoint de execucoes com page e size', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(DbInspectorService);

    let total = -1;
    service.listEmailScheduleExecutions('abc', 1, 20).subscribe((res) => (total = res.total));

    const req = http.expectOne((r) => r.url.endsWith('/email/schedules/abc/executions'));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.get('size')).toBe('20');
    req.flush({ items: [], page: 1, size: 20, total: 41 });
    expect(total).toBe(41);
    http.verify();
  });
});
