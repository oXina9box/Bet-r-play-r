#!/usr/bin/env python3
"""Recalculate an isolated Calc document; inspect real values without GUI."""
import argparse
import json
import os
import pathlib
import signal
import subprocess
import tempfile
import time
import uuid
import uno


def property_value(name, value):
    prop = uno.createUnoStruct('com.sun.star.beans.PropertyValue')
    prop.Name, prop.Value = name, value
    return prop


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('workbook')
    parser.add_argument('--output', required=True)
    parser.add_argument('--set', action='append', default=[])
    parser.add_argument('--save', action='store_true')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='bet-calc-') as directory:
        pipe = 'bet_' + uuid.uuid4().hex
        stderr_path = pathlib.Path(directory) / 'lo.stderr'
        with open(stderr_path, 'w+b') as stderr_file:
            process = subprocess.Popen([
                'libreoffice', '-env:UserInstallation=' + pathlib.Path(directory).as_uri(),
                '--headless', '--nologo', '--nodefault', '--norestore',
                '--accept=pipe,name=' + pipe + ';urp;StarOffice.ServiceManager'],
                stdout=subprocess.DEVNULL, stderr=stderr_file, start_new_session=True)
            document = None
            desktop = None
            try:
                local = uno.getComponentContext()
                resolver = local.ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', local)
                remote = None
                for _ in range(400):
                    if process.poll() is not None:
                        stderr_file.flush()
                        raise RuntimeError('LibreOffice stopped: ' + stderr_path.read_text(errors='replace')[-1000:])
                    try:
                        remote = resolver.resolve('uno:pipe,name=' + pipe + ';urp;StarOffice.ComponentContext')
                        break
                    except Exception:
                        time.sleep(0.1)
                if remote is None:
                    raise RuntimeError('Cannot connect to isolated LibreOffice process')
                desktop = remote.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', remote)
                document = desktop.loadComponentFromURL(pathlib.Path(args.workbook).resolve().as_uri(), '_blank', 0,
                    (property_value('Hidden', True), property_value('UpdateDocMode', 3)))
                if document is None:
                    raise RuntimeError('Calc could not open workbook')
                for edit in args.set:
                    reference, encoded = edit.split('=', 1)
                    sheet, address = reference.split('!', 1)
                    value = json.loads(encoded)
                    cell = document.Sheets.getByName(sheet).getCellRangeByName(address)
                    if value is None:
                        cell.clearContents(23)  # Values, dates, strings and formulas; preserve input formatting and validation.
                    elif isinstance(value, bool):
                        cell.setFormula('=TRUE()' if value else '=FALSE()')
                    elif isinstance(value, (int, float)):
                        cell.setValue(value)
                    else:
                        cell.setString(str(value))
                document.calculateAll()
                output = {}

                def inspect(sheet, start_col, width, last, error_end_col=None):
                    values = sheet.getCellRangeByPosition(start_col, 0, start_col + width - 1, last).getDataArray()
                    errors = []
                    for row in range(last + 1):
                        for col in range(start_col, (error_end_col if error_end_col is not None else start_col + width - 1) + 1):
                            cell = sheet.getCellByPosition(col, row)
                            error = cell.getError()
                            if error:
                                errors.append({'row': row+1, 'column': col+1, 'error': error, 'formula': cell.getFormula()})
                    return {'values': values, 'errors': errors}

                if (document.Sheets.hasByName('Test Options') and
                        document.Sheets.getByName('Test Options').getCellRangeByName('Z1').getString() == 'BET_R_KICKOFF_GROUPS_V4'):
                    sheet = document.Sheets.getByName('Test Results')
                    cursor = sheet.createCursor()
                    cursor.gotoEndOfUsedArea(False)
                    output['Test Results'] = inspect(sheet, 0, 33, cursor.RangeAddress.EndRow,
                                                      cursor.RangeAddress.EndColumn)
                    options = document.Sheets.getByName('Test Options')
                    cursor = options.createCursor()
                    cursor.gotoEndOfUsedArea(False)
                    output['Test Options'] = inspect(options, 0, 5, cursor.RangeAddress.EndRow,
                                                     cursor.RangeAddress.EndColumn)
                    output['sheetNames'] = list(document.Sheets.getElementNames())
                elif document.Sheets.hasByName('Configurations'):
                    settings = document.Sheets.getByName('Configurations')
                    column = 'Z' if settings.getCellRangeByName('Z1').getString() == 'BET_R_COMPACT_V1' else 'W'
                    if settings.getCellRangeByName(column + '1').getString() != 'BET_R_COMPACT_V1':
                        raise RuntimeError('Compact workbook metadata is missing')
                    data = settings.getCellRangeByName(column + '2').getString()
                    if data.startswith('BET_R_PARTS:'):
                        data = ''.join(settings.getCellRangeByName(column + str(i + 3)).getString()
                                       for i in range(int(data[12:])))
                    metadata = json.loads(data)
                    sheet = document.Sheets.getByName('Config Results')
                    cursor = sheet.createCursor()
                    cursor.gotoEndOfUsedArea(False)
                    last = cursor.RangeAddress.EndRow
                    for name in metadata['ledgerNames']:
                        mapping = metadata['maps'][name]
                        output[name] = inspect(sheet, mapping['col'], 31, last)
                    comparison = inspect(sheet, 0, 18, metadata['count'] + 3)
                    comparison['values'] = comparison['values'][3:]
                    output['Comparison'] = comparison
                    output['Config Results'] = inspect(sheet, 0, 12, last)
                    output['sheetNames'] = list(document.Sheets.getElementNames())
                else:
                    for sheet in document.Sheets:
                        if sheet.Name in ['Guide', 'Rounds', 'Scenarios', 'Rules', 'Overrides', 'Ladders']:
                            continue
                        cursor = sheet.createCursor()
                        cursor.gotoEndOfUsedArea(False)
                        output[sheet.Name] = inspect(sheet, 0, 12 if sheet.Name == 'Comparison' else 31, cursor.RangeAddress.EndRow)
                pathlib.Path(args.output).write_text(json.dumps(output))
                if args.save:
                    document.store()
                print('CALC_RECALCULATED ' + str(sum(len(s['errors']) for s in output.values() if isinstance(s, dict))) + ' errors')
            finally:
                if document is not None:
                    try:
                        document.close(True)
                    except Exception:
                        pass
                if desktop is not None:
                    try:
                        desktop.terminate()
                    except Exception:
                        pass
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    process.wait()


if __name__ == '__main__':
    main()
