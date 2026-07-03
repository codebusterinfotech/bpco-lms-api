// src/entities/tenant/due-date-reminder.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** tenant.due_date_reminders — idempotency ledger for due-date reminder emails (scope §17). */
@Entity({ name: 'due_date_reminders' })
export class DueDateReminder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'enrolment_id', type: 'uuid' })
  enrolmentId: string;

  @Column({ name: 'reminder_type', type: 'varchar', length: 20 })
  reminderType: string; // 7_day | 2_day | due_today | overdue

  @CreateDateColumn({ name: 'sent_at', type: 'timestamptz' })
  sentAt: Date;
}
