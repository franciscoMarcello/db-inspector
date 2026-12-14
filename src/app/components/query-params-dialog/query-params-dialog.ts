// query-params-dialog.component.ts
import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { AppButtonComponent } from '../shared/app-button/app-button.component';

export interface QueryParam {
  name: string;
  value: string;
}

@Component({
  selector: 'app-query-params-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, AppButtonComponent],
  templateUrl: './query-params-dialog.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./query-params-dialog.css'],
})
export class QueryParamsDialog {
  params: QueryParam[] = [];

  constructor(
    @Inject(MAT_DIALOG_DATA) data: { params: QueryParam[] },
    private dialogRef: MatDialogRef<QueryParamsDialog>
  ) {
    this.params = data?.params?.map((p) => ({ ...p })) ?? [];
  }

  get canApply(): boolean {
    return this.params.length > 0;
  }

  onCancel() {
    this.dialogRef.close();
  }

  onApply() {
    if (!this.canApply) {
      return;
    }
    this.dialogRef.close(this.params);
  }
}
