import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type { Observable } from 'rxjs';
import type { SiteInput, VillageSummary } from '../core/models';

export interface Webhook {
  url: string;
  secret: string;
}

@Service()
export class VillageApi {
  private readonly http = inject(HttpClient);

  createVillage(name: string): Observable<VillageSummary> {
    return this.http.post<VillageSummary>('/api/villages', { name });
  }

  updateVillage(
    id: string,
    changes: Partial<Pick<VillageSummary, 'name' | 'published'>>,
  ): Observable<VillageSummary> {
    return this.http.patch<VillageSummary>(`/api/villages/${id}`, changes);
  }

  deleteVillage(id: string): Observable<void> {
    return this.http.delete<void>(`/api/villages/${id}`);
  }

  saveWebhook(id: string, url: string): Observable<Webhook> {
    return this.http.put<Webhook>(`/api/villages/${id}/webhook`, { url });
  }

  deleteWebhook(id: string): Observable<void> {
    return this.http.delete<void>(`/api/villages/${id}/webhook`);
  }

  createSite(villageId: string, input: SiteInput): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`/api/villages/${villageId}/sites`, input);
  }

  updateSite(id: string, input: SiteInput): Observable<void> {
    return this.http.put<void>(`/api/sites/${id}`, input);
  }

  deleteSite(id: string): Observable<void> {
    return this.http.delete<void>(`/api/sites/${id}`);
  }
}
