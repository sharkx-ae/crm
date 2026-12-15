import { describe, expect, it } from 'vitest';
import { detectContact, hasContactDetail } from './detect.ts';

describe('detectContact', () => {
  it('standard names', () => {
    expect(
      detectContact({ name: 'Sara Ali', phone: '050 111 2233', email: 'sara@example.com' }),
    ).toEqual({ name: 'Sara Ali', phone: '050 111 2233', email: 'sara@example.com' });
  });

  it('other spellings and builders: your-name, tel, e-mail, Mobile Number', () => {
    expect(
      detectContact({ 'your-name': 'Omar', tel: '+971 50 412 7781', 'e-mail': 'o@x.ae' }),
    ).toEqual({ name: 'Omar', phone: '+971 50 412 7781', email: 'o@x.ae' });
    expect(detectContact({ 'Full Name': 'Omar H', 'Mobile Number': '0504127781' })).toEqual({
      name: 'Omar H',
      phone: '0504127781',
    });
  });

  it('first + last name are joined', () => {
    expect(detectContact({ first_name: 'Sara', last_name: 'Ali' })).toEqual({ name: 'Sara Ali' });
    expect(detectContact({ firstName: 'Sara' })).toEqual({ name: 'Sara' });
  });

  it('Arabic keys and Arabic names', () => {
    expect(detectContact({ الاسم: 'محمد علي', جوال: '0501112233' })).toEqual({
      name: 'محمد علي',
      phone: '0501112233',
    });
  });

  it('an email or +phone is found by its value when the key says nothing', () => {
    expect(detectContact({ field_1: 'a@b.com', field_2: '+971501112233' })).toEqual({
      phone: '+971501112233',
      email: 'a@b.com',
    });
  });

  it('a name is never guessed from a value', () => {
    expect(detectContact({ message: 'Sara Ali wants a villa', field_1: 'Sara' })).toEqual({});
  });

  it('does not take the wrong field', () => {
    // company, user name and a page url are not the person's name; a zip, budget or order id is not a phone
    expect(
      detectContact({
        company_name: 'Acme',
        username: 'sara99',
        company_website: 'https://acme.example',
        zip: '1234567',
        budget: '5000000',
        order_id: '+12345678',
        'country-code': '+971',
      }),
    ).toEqual({});
  });

  it('a key that only contains tel, cell or "number" is not a phone key', () => {
    expect(
      detectContact({
        hotel: '0501112233',
        excellent_rating: '0501112233',
        'رقم الطلب': '0501112233',
      }),
    ).toEqual({});
  });

  it('a phone with letters, too few digits, or a date is not a phone', () => {
    expect(detectContact({ phone: 'call me' })).toEqual({});
    expect(detectContact({ phone: '12345' })).toEqual({});
    expect(detectContact({ date: '2026-12-08' })).toEqual({});
  });

  it('utm and click ids are never read as contact details', () => {
    expect(detectContact({ utm_source: 'a@b.com', gclid: '+971501112233' })).toEqual({});
  });

  it('blank values are skipped and the next real one wins', () => {
    expect(
      detectContact({ name: '  ', 'your-name': 'Omar', phone: '', mobile: '0501112233' }),
    ).toEqual({
      name: 'Omar',
      phone: '0501112233',
    });
  });
});

describe('hasContactDetail', () => {
  it('is false for a post of hidden fields only: tags, source, utm values, consent, a default select', () => {
    expect(
      hasContactDetail({
        tags: 'Korean LP',
        source: 'Korean Laser Hero Form - EN',
        concern: 'Pigmentation & melasma',
        consent: 'on',
        utm_source: 'google',
        utm_content: '834310412839',
        gclid: 'CjwKCAiA54PZBhAqEiwAqaOYd8eTkNAINfFNoVBFf2m28eQRvPJB',
      }),
    ).toBe(false);
    expect(hasContactDetail({})).toBe(false);
  });

  it('is true with a name, a phone or an email under a known key', () => {
    expect(hasContactDetail({ name: 'Sara' })).toBe(true);
    expect(hasContactDetail({ phone: '050 111 2233' })).toBe(true);
    expect(hasContactDetail({ email: 'a@b.com' })).toBe(true);
  });

  it('is false when the only number is a hidden id, a timestamp or a reference', () => {
    expect(hasContactDetail({ form_id: '1734300021', post_id: '48215903', tags: 'LP' })).toBe(
      false,
    );
    expect(hasContactDetail({ submitted_at: '1734300021123', order_ref: '2026121500' })).toBe(
      false,
    );
  });

  it('is true for a phone or email under an unusual key, so a real lead is never lost', () => {
    expect(hasContactDetail({ contact_no: '0501112233' })).toBe(true);
    expect(hasContactDetail({ 'how to reach you': 'sara@example.com' })).toBe(true);
  });
});
