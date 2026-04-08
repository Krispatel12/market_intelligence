import pandas as pd
from datetime import datetime
from ingestion.agent_analysis import AIAgentAnalyzer
import json

def test_cycle_aware_logic():
    # Scenario: Current Month is April 2026. 
    # Today (Global Latest in Dataset) is April 6, 2026.
    
    data = [
        # Customer A: Anniversary Day 26. (Last bought March 26).
        # Today is April 6. Result should be "Upcoming Cycle" because 6 < 26.
        {"date": "2026-03-26", "customer_id": "CUST_A", "customer_name": "Veer Patel", "product_name": "PROD_1", "quantity_sold": 100, "current_stock": 50},
        
        # Customer B: Anniversary Day 3. (Last bought March 3).
        # Today is April 6. Result should be "Liya Hi Nahi" because 6 >= 3 and current_qty is 0.
        {"date": "2026-03-03", "customer_id": "CUST_B", "customer_name": "Late Customer", "product_name": "PROD_2", "quantity_sold": 50, "current_stock": 10},
        
        # Global Latest Marker (Today is April 6)
        {"date": "2026-04-06", "customer_id": "MARKER", "customer_name": "Marker", "product_name": "PROD_3", "quantity_sold": 1, "current_stock": 1},
    ]
    
    df = pd.DataFrame(data)
    df["date"] = pd.to_datetime(df["date"])
    
    analyzer = AIAgentAnalyzer(df)
    # We need to run the analysis phases
    payload = analyzer.run_deterministic_inventory_intelligence()
    if payload.get("status") == "error":
        print(f"Analysis Error: {payload.get('reason')}")
        return

    cleaned_df = payload["cleaned_df"]
    customers = analyzer._build_customers(cleaned_df)
    
    print("\n--- Cycle-Aware Logic Test Results ---")
    for c in customers:
        if c["customer_id"] == "MARKER": continue
        print(f"Customer: {c['name']}")
        print(f"  Intensity Level: {c['intensity_level']}")
        print(f"  Reason: {c['reason']}")
        print("-" * 30)
        
        if c["customer_id"] == "CUST_A":
            assert c["intensity_level"] == "STABLE", f"Expected STABLE for CUST_A, got {c['intensity_level']}"
            assert "Upcoming Cycle" in c["intensity_label"], f"Expected Upcoming Cycle label for CUST_A"
        
        if c["customer_id"] == "CUST_B":
            assert c["intensity_level"] == "LIYA_HI_NAHI", f"Expected LIYA_HI_NAHI for CUST_B, got {c['intensity_level']}"

    print("\nSUCCESS: Cycle-aware logic works as expected!")

if __name__ == "__main__":
    try:
        test_cycle_aware_logic()
    except Exception as e:
        print(f"Test Failed: {str(e)}")
        import traceback
        traceback.print_exc()
