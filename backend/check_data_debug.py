from ingestion.models import DataCleanerRun
import json
try:
    run = DataCleanerRun.objects.last()
    if run and run.payload and run.payload.raw_data:
        data = run.payload.raw_data[0]
        print(json.dumps(list(data.keys())))
        print(json.dumps(data))
    else:
        print("No data found")
except Exception as e:
    print(f"Error: {str(e)}")
