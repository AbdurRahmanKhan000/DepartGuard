-- Starting values for Increment 2. All of this is stored data that can be changed without
-- touching the program. The legal fees and the Protector offices are taken from the Bureau's own pages; the verdict
-- weights, the questions and the documents are the developer's starting values, still to be
-- confirmed by the project owner (see the change requests of Increment 2).

-- More zone city names. The Bureau's foreign jobs page writes the zone as a city name
-- ("680/Rawalpindi"); its licence list writes a code ("0680 / RWP"). The codes of zones
-- not listed in the zone table are not known yet, so nothing is invented here: a foreign
-- job whose zone name has no code is tied to its licence by licence number and holder name.

-- Legal fees (FR-24). Figures as printed on the Bureau's own "Emigrant Fee Structure" page,
-- saved by the project owner on 6 December 2026 (the page carries no notification number).
insert into legal_fee (offer_kind, item_code, item_label, amount, position, last_confirmed, source_note) values
  ('agent', 'service_charge', 'OEP service charges', 15000, 1, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent', 'welfare_fund', 'Welfare Fund (OPF)', 4000, 2, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent', 'insurance', 'Insurance premium', 2500, 3, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent', 'registration', 'Registration fee', 500, 4, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent', 'oec_fee', 'OEC fee', 200, 5, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent_processing', 'processing_charge', 'OEP service charges (processing cases)', 6000, 1, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent_processing', 'welfare_fund', 'Welfare Fund (OPF)', 4000, 2, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent_processing', 'insurance', 'Insurance premium', 2500, 3, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent_processing', 'registration', 'Registration fee', 500, 4, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('agent_processing', 'oec_fee', 'OEC fee', 200, 5, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('direct', 'welfare_fund', 'Welfare Fund (OPF)', 4000, 1, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('direct', 'insurance', 'Insurance premium', 2500, 2, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('direct', 'registration', 'Registration fee', 2500, 3, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.'),
  ('direct', 'oec_fee', 'OEC fee', 200, 4, '2026-12-06', 'Bureau of Emigration and Overseas Employment, Emigrant Fee Structure page (https://beoe.gov.pk/fee-structure-emigrant), saved on 6 December 2026.');

-- Flags and their weights (FR-28, FR-29). Starting values chosen by the developer.
insert into scoring_rule (flag_code, description, points, hard_rule) values
  ('agent.no_licence',          'No licence was found for the agent',                                   100, true),
  ('status.expired',            'The licence is marked Expired',                                        100, true),
  ('status.suspended',          'The licence is marked Suspended',                                      100, true),
  ('status.cancelled',          'The licence is marked Cancelled',                                      100, true),
  ('status.surrendered',        'The licence is marked Surrendered',                                    100, true),
  ('status.invalid',            'The licence is marked Invalid',                                        100, true),
  ('status.valid_but_expired',  'The licence is marked Valid but its expiry date has passed',           100, true),
  ('copycat.possible',          'The name copies a licensed name but the phone or city does not match', 100, true),
  ('copycat.not_confirmed',     'A similar licensed name exists but nothing ties the offer to it',       30, false),
  ('number.unreadable',         'The licence number could not be read',                                  30, false),
  ('number.several',            'More than one licence has the number entered',                          20, false),
  ('number.not_found',          'The licence number entered is not on the list',                         30, false),
  ('closest.listed',            'No licensed name is close to the name entered',                         20, false),
  ('closest.none',              'No licensed agent with a similar name was found',                       20, false),
  ('compare.name.mismatch',     'The agent name differs from the official record',                       20, false),
  ('compare.phone.mismatch',    'The phone number differs from the official record',                     10, false),
  ('compare.city.mismatch',     'The office city differs from the official record',                      10, false),
  ('permission.unreadable',     'The permission number could not be read',                               20, false),
  ('permission.not_found',      'The permission number is not on the foreign jobs list',                 40, false),
  ('permission.other_licence',  'The permission belongs to a different licence',                         40, false),
  ('permission.country_differs','The promised country differs from the permission',                      30, false),
  ('permission.job_differs',    'The promised job title differs from the permission',                    15, false),
  ('permission.salary_differs', 'The promised salary differs from the permission',                       15, false),
  ('money.over_legal_total',    'The amount asked is more than the legal fee total',                     30, false),
  ('money.risky_route',         'Payment to a personal account, a mobile wallet, or cash with no receipt', 25, false),
  ('money.before_permission',   'Money is demanded before a permission number has been given',           25, false);

insert into check_setting (key, value, description) values
  ('verdict.danger_points',    50, 'Point total at or above which the verdict is Danger; below it, with any flag, the verdict is Caution'),
  ('verdict.unlisted_flag_points', 10, 'Points for a flag that has no row in scoring_rule'),
  ('salary.tolerance_percent',  0, 'A promised salary within this percentage of the permission salary is treated as the same');

-- Questions to ask and documents to demand (FR-32). Starting wording chosen by the developer.
insert into guidance_item (kind, applies_to, position, body) values
  ('question', 'agent',  1, 'What is your licence number, and may I see the licence itself?'),
  ('question', 'agent',  2, 'What is the permission number the Bureau gave for this job?'),
  ('question', 'agent',  3, 'Who is the employer, and in which city is the job?'),
  ('question', 'agent',  4, 'What is the salary in the contract, in which currency, and who pays for food, housing and the ticket?'),
  ('question', 'agent',  5, 'What exactly is each rupee of the amount for, and will I get a receipt for each part?'),
  ('question', 'agent',  6, 'Into which bank account, in whose name, is the money to be paid?'),
  ('question', 'direct', 1, 'Who is the employer, and how can I reach the company on a number or address I find myself?'),
  ('question', 'direct', 2, 'What is the salary in the contract, in which currency, and who pays for food, housing and the ticket?'),
  ('question', 'direct', 3, 'Who is asking me for money, and what exactly is it for?'),
  ('document', 'agent',  1, 'The agent''s licence, with its number and expiry date'),
  ('document', 'agent',  2, 'The Bureau''s permission for this job, with its permission number'),
  ('document', 'all',    3, 'The written job contract (foreign service agreement) with the salary, job title and employer'),
  ('document', 'all',    4, 'A receipt for every payment, showing who received it and what it was for'),
  ('document', 'all',    5, 'Receipts for the air ticket, the medical test and the visa, if you are charged for them'),
  ('document', 'direct', 6, 'The visa and the employer''s offer letter, to register yourself with the Protector of Emigrants');

-- Protector of Emigrants offices (FR-33). The 13 offices, their addresses, telephone numbers and
-- e-mail addresses are as printed on the Bureau's own "Protectorate of Emigrant Offices" page
-- (https://beoe.gov.pk/protectorate-of-emigrant-offices), saved by the project owner on 6 December 2026.
insert into protector_office (name, city, address, phone, email, note) values
  ('Protector of Emigrants, Karachi', 'Karachi', '14-J, Block No.6, Near KFC, Nursery, PECHS, Karachi', '+92-21-34531941, +92-21-34398711, +92-21-34331231, +92-21-34538990, +92-21-34331232', 'pe.karachi@beoe.gov.pk', null),
  ('Protector of Emigrants, Rawalpindi', 'Rawalpindi', 'Meridian Mall, 1st Floor, Main Murree Road, Rehmanabad Metro Bus Stop, Rawalpindi', '+92-51-9290439, +92-51-9290569, +92-51-9291507, +92-51-9291192, +92-51-9290440, +051-9290543', 'pe.rawalpindi@beoe.gov.pk', null),
  ('Protector of Emigrants, Peshawar', 'Peshawar', 'Canal Road, Sikandar Town, Opposite Gulbahar Police Station, GT Road, Peshawar', '+92-91-9225480, +92-91-9225481, +92-91-9225483', 'pe.peshawar@beoe.gov.pk', null),
  ('Protector of Emigrants, Lahore', 'Lahore', '117-G Block, Model Town Lahore.', '+9242399333859, +9242399333861', 'pe.lahore@beoe.gov.pk', null),
  ('Protector of Emigrants, Quetta', 'Quetta', 'Banglow No. D-12, Railway Housing Society, Joint Road, Quetta', '+92-81-9202436', 'pe.quetta@beoe.gov.pk', null),
  ('Protector of Emigrants, Multan', 'Multan', 'H.No. 338, Naqash band colony, Street FIA Wali, Chowk Rasheed abad, Multan', '+92-61-9330438, 92-61-9330439', 'pe.multan@beoe.gov.pk', null),
  ('Protector of Emigrants, Malakand', 'Batkhela', '2nd Floor, Gul City Center, Totakan road, Batkhela, Malakand.', '+92-932-411483', 'pe.malakand@beoe.gov.pk', null),
  ('Protector of Emigrants, DG Khan', 'Dera Ghazi Khan', 'House No. 5-C, Khyaban-e-Sawar, Multan Road Opp. Zarai Tarkeeati Bank Dere Ghazi Khan', '0649330204, 0649330205', 'pe.dgkhan@beoe.gov.pk', null),
  ('Protector of Emigrants, Sialkot', 'Sialkot', '1st Floor, Kuwaiti Tower, Airport Road, Godhpur Sialkot', '+92-52-9330200, +92-52-9330201', 'pe.sialkot@beoe.gov.pk', 'The Bureaus page excludes Tehsil Wazirabad from Gujranwala for this office.'),
  ('Protector of Emigrants, Islamabad', 'Islamabad', 'Plot 10, Emigration Tower, 7th Floor (Hall-A), G-8/1, Islamabad.', null, null, 'Sub-office under the Protector of Emigrants, Rawalpindi.'),
  ('Protector of Emigrants, Sukkur', 'Sukkur', 'Banglow No. 200, Block B, Dua Road, Near IBA University, Sukkur', null, 'pe.sukkur@beoe.gov.pk', null),
  ('Protector of Emigrants, Abbottabad', 'Abbottabad', 'Ground Floor & Basement, Zain Plaza, Opp Virtual University, Main Manshera Road, Cantt, Abbottabad.', '0992-921638', 'pe.abbottabad@beoe.gov.pk', null),
  ('Protector of Emigrants, Gujrat', 'Gujrat', 'Old GT Road, Ground Floor, State Life Building, Gujrat', null, null, null);

-- Which office serves which district, from the "Areas of Jurisdiction" on the same page. The page
-- spells several districts differently from the district list of this system, so each line below was
-- matched by hand. Where the page names a district that has since been divided and the parts keep its
-- name (Dir, Chitral, Kohistan, South Waziristan), every part is tied to the office. A district the
-- page does not name gets no row, and its result shows the whole list of offices instead:
-- Chiniot, Kot Addu, Murree, Nankana Sahib, Talagang, Taunsa, Keamari, Kolai Palas and Hub.
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Karachi'
     and (d.name in ('Badin', 'Hyderabad', 'Jamshoro', 'Karachi Central', 'Karachi East', 'Karachi South', 'Karachi West', 'Korangi', 'Malir', 'Matiari', 'Mirpur Khas', 'Shaheed Benazirabad', 'Sujawal', 'Tando Allahyar', 'Tando Muhammad Khan', 'Tharparkar', 'Thatta', 'Umerkot', 'Lasbela', 'Khuzdar', 'Gwadar'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Rawalpindi'
     and (d.name in ('Rawalpindi', 'Attock', 'Chakwal') or (d.province = 'Azad Jammu and Kashmir' and d.name not in ('Bhimber')) or (d.province = 'Gilgit-Baltistan'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Peshawar'
     and (d.name in ('Charsadda', 'Khyber', 'Mohmand', 'Nowshera', 'Peshawar', 'Mardan', 'Swabi', 'Hangu', 'Karak', 'Kohat', 'Kurram', 'Orakzai', 'Bannu', 'Lakki Marwat', 'North Waziristan', 'Dera Ismail Khan', 'Lower South Waziristan', 'Upper South Waziristan', 'Tank'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Lahore'
     and (d.name in ('Lahore', 'Kasur', 'Okara', 'Sheikhupura', 'Faisalabad', 'Jhang', 'Toba Tek Singh', 'Hafizabad', 'Sargodha', 'Mianwali', 'Khushab', 'Pakpattan'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Quetta'
     and ((d.province = 'Balochistan' and d.name not in ('Lasbela', 'Khuzdar', 'Gwadar', 'Hub')));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Multan'
     and (d.name in ('Multan', 'Bahawalpur', 'Bahawalnagar', 'Lodhran', 'Muzaffargarh', 'Sahiwal', 'Vehari', 'Khanewal'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Malakand'
     and (d.name in ('Lower Dir', 'Upper Dir', 'Swat', 'Malakand', 'Buner', 'Lower Chitral', 'Upper Chitral', 'Bajaur', 'Shangla'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, DG Khan'
     and (d.name in ('Dera Ghazi Khan', 'Bhakkar', 'Layyah', 'Rahim Yar Khan', 'Rajanpur'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Sialkot'
     and (d.name in ('Gujranwala', 'Sialkot', 'Narowal'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Islamabad'
     and (d.name in ('Islamabad'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Sukkur'
     and (d.name in ('Dadu', 'Ghotki', 'Jacobabad', 'Kashmore', 'Qambar Shahdadkot', 'Khairpur', 'Larkana', 'Naushahro Feroze', 'Sanghar', 'Shikarpur', 'Sukkur'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Abbottabad'
     and (d.name in ('Abbottabad', 'Battagram', 'Haripur', 'Upper Kohistan', 'Lower Kohistan', 'Mansehra', 'Torghar'));
insert into district_protector_office (district_id, office_id)
  select d.id, o.id from district d, protector_office o
   where o.name = 'Protector of Emigrants, Gujrat'
     and (d.name in ('Gujrat', 'Jhelum', 'Mandi Bahauddin', 'Bhimber', 'Wazirabad'));

-- Other ways people write a country, so that "KSA" is not reported as a different country
-- from "Saudi Arabia" (FR-23). Stored data; more can be added.
create table country_alias (
  alias   text primary key,   -- small letters
  country text not null       -- small letters, as on the foreign jobs list
);
insert into country_alias (alias, country) values
  ('ksa', 'saudi arabia'), ('saudia', 'saudi arabia'), ('saudi', 'saudi arabia'), ('kingdom of saudi arabia', 'saudi arabia'),
  ('uae', 'united arab emirates'), ('u a e', 'united arab emirates'), ('emirates', 'united arab emirates'),
  ('dubai', 'united arab emirates'), ('abu dhabi', 'united arab emirates'), ('sharjah', 'united arab emirates'),
  ('uk', 'united kingdom'), ('england', 'united kingdom'), ('usa', 'united states'), ('america', 'united states');
