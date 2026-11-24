// OP115: live notice streams keep no memory for people who are no longer connected.
import { NotificationService } from './notification.service';

describe('Notification streams (OP115)', () => {
  const svc = () => new NotificationService({} as never);
  const publish = (s: NotificationService, userId: string) =>
    (s as unknown as { publish: (n: unknown) => void }).publish({
      id: 'n1', userId, eventKey: 'enrolment_created', title: 't', body: 'b', icon: null, priority: 'normal',
      actionUrl: null, actionLabel: null, metadata: {}, isRead: false, createdAt: new Date(),
    });

  it('OP115: the entry goes when the last stream of a user closes, and stays while one is open', () => {
    const s = svc();
    const got: string[] = [];
    const tab1 = s.subscribe('u1').subscribe((m) => got.push(`tab1:${m.type}`));
    const tab2 = s.subscribe('u1').subscribe((m) => got.push(`tab2:${m.type}`));
    expect(s.openStreamUsers()).toBe(1);

    tab1.unsubscribe();
    expect(s.openStreamUsers()).toBe(1); // tab 2 still open
    publish(s, 'u1');
    expect(got).toEqual(['tab2:notification.created']);

    tab2.unsubscribe();
    expect(s.openStreamUsers()).toBe(0);
  });

  it('OP115: a notice for someone with no open stream is simply dropped, nothing kept', () => {
    const s = svc();
    publish(s, 'nobody');
    expect(s.openStreamUsers()).toBe(0);
    const again = s.subscribe('u2').subscribe();
    again.unsubscribe();
    expect(s.openStreamUsers()).toBe(0);
  });
});
