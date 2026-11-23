#!/usr/bin/env python3
import os
import json
import zipfile
import datetime
import xml.etree.ElementTree as ET

DATASET_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../dataset.xlsx'))
OUTPUT_PATH = '/tmp/orders-data.json'

NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'

def excel_to_iso(serial_str):
    if not serial_str:
        return None
    try:
        val = float(serial_str)
        # Excel epoch: 1899-12-30
        dt = datetime.datetime(1899, 12, 30, tzinfo=datetime.timezone.utc) + datetime.timedelta(days=val)
        return dt.isoformat()
    except Exception:
        return None

def main():
    print(f"Reading dataset: {DATASET_PATH}")
    with zipfile.ZipFile(DATASET_PATH, 'r') as z:
        shared_strings = []
        if 'xl/sharedStrings.xml' in z.namelist():
            ss_root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in ss_root.findall(f'{{{NS_MAIN}}}si'):
                text = ''.join(t.text for t in si.iter(f'{{{NS_MAIN}}}t') if t.text)
                shared_strings.append(text)

        def parse_sheet(path):
            root = ET.fromstring(z.read(path))
            rows = []
            for row in root.iter(f'{{{NS_MAIN}}}row'):
                cells = {}
                for c in row.iter(f'{{{NS_MAIN}}}c'):
                    r_attr = c.attrib.get('r', '')
                    col_letters = ''.join([ch for ch in r_attr if ch.isalpha()])
                    col_idx = 0
                    for ch in col_letters:
                        col_idx = col_idx * 26 + (ord(ch.upper()) - ord('A') + 1)
                    col_idx -= 1
                    v = c.find(f'{{{NS_MAIN}}}v')
                    val = v.text if v is not None else ''
                    t = c.attrib.get('t')
                    if t == 's' and val:
                        val = shared_strings[int(val)]
                    cells[col_idx] = val
                if cells:
                    max_col = max(cells.keys())
                    rows.append([cells.get(i, '') for i in range(max_col + 1)])
            return rows

        orders_raw = parse_sheet('xl/worksheets/sheet4.xml')
        oi_raw = parse_sheet('xl/worksheets/sheet5.xml')

    print(f"Read {len(orders_raw)} order rows and {len(oi_raw)} order item rows.")

    # Parse items
    items_by_order = {}
    total_items = 0
    for r in oi_raw[1:]:
        if len(r) > 4 and r[1] and r[2]:
            order_item_id = r[1]
            order_id = r[2]
            menu_id = r[3]
            qty = float(r[4]) if r[4] else 1.0
            unit_price = float(r[5]) if len(r) > 5 and r[5] else 0.0
            line_sub = float(r[7]) if len(r) > 7 and r[7] else (qty * unit_price)

            if order_id not in items_by_order:
                items_by_order[order_id] = []
            items_by_order[order_id].append({
                'order_item_id': order_item_id,
                'menu_id': menu_id,
                'quantity': qty,
                'unit_price': unit_price,
                'line_subtotal': line_sub
            })
            total_items += 1

    print(f"Grouped {total_items} items into {len(items_by_order)} orders.")

    orders = []
    for r in orders_raw[1:]:
        if len(r) > 1 and r[1] and r[1].startswith('ORD'):
            order_id = r[1]
            ordered_at = excel_to_iso(r[2]) if len(r) > 2 else None
            order_source = r[3] if len(r) > 3 else 'QR'
            service_type = r[4] if len(r) > 4 else 'dine_in'
            table_no = r[5] if len(r) > 5 else ''
            order_status = r[6] if len(r) > 6 else 'completed'
            payment_status = r[7] if len(r) > 7 else 'paid'
            paid_at = excel_to_iso(r[8]) if len(r) > 8 and r[8] else None
            completed_at = excel_to_iso(r[9]) if len(r) > 9 and r[9] else None
            payment_method = r[10] if len(r) > 10 else 'QRIS'
            subtotal = float(r[11]) if len(r) > 11 and r[11] else 0.0
            total_amount = float(r[14]) if len(r) > 14 and r[14] else subtotal

            orders.append({
                'order_id': order_id,
                'ordered_at': ordered_at,
                'order_source': order_source,
                'service_type': service_type,
                'table_no': table_no,
                'order_status': order_status,
                'payment_status': payment_status,
                'paid_at': paid_at,
                'completed_at': completed_at,
                'payment_method': payment_method,
                'subtotal': subtotal,
                'total_amount': total_amount,
                'items': items_by_order.get(order_id, [])
            })

    print(f"Extracted {len(orders)} valid orders.")

    with open(OUTPUT_PATH, 'w') as f:
        json.dump(orders, f, indent=2)

    print(f"Wrote orders dataset JSON to {OUTPUT_PATH} ({os.path.getsize(OUTPUT_PATH)} bytes).")

if __name__ == '__main__':
    main()
