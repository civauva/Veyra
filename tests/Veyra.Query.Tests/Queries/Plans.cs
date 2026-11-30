using System.Globalization;

namespace Veyra.Query.Tests.Queries;

/// <summary>
/// Hand-written execution plans in the shape of SQL Server's showplan XML, one problem each, for the tuning advisor's
/// tests (ADR 0044). The tables are made up.
/// </summary>
internal static class Plans
{
    /// <summary>An index seek on IX_Orders_Customer, then a key lookup of Total and Status for 500 rows.</summary>
    public static string Lookup => Wrap(
        """
        <RelOp NodeId="0" PhysicalOp="Nested Loops" LogicalOp="Inner Join" EstimateRows="500" EstimatedTotalSubtreeCost="1.5">
          <OutputList />
          <NestedLoops Optimized="0">
            <RelOp NodeId="1" PhysicalOp="Index Seek" LogicalOp="Index Seek" EstimateRows="500" EstimatedTotalSubtreeCost="0.1">
              <OutputList />
              <IndexScan Ordered="1">
                <Object Database="[Shop]" Schema="[dbo]" Table="[Orders]" Index="[IX_Orders_Customer]" IndexKind="NonClustered" />
              </IndexScan>
            </RelOp>
            <RelOp NodeId="2" PhysicalOp="Key Lookup" LogicalOp="Key Lookup" EstimateRows="1" EstimateExecutions="500" EstimatedTotalSubtreeCost="1.2">
              <OutputList>
                <ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Orders]" Column="Total" />
                <ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Orders]" Column="Status" />
              </OutputList>
              <IndexScan Lookup="1" Ordered="1">
                <Object Database="[Shop]" Schema="[dbo]" Table="[Orders]" Index="[PK_Orders]" IndexKind="Clustered" />
              </IndexScan>
            </RelOp>
          </NestedLoops>
        </RelOp>
        """);

    /// <summary>A clustered index scan with the predicate Status = 'open'.</summary>
    public static string Scan(double tableRows, double rowsKept) => Wrap(string.Create(
        CultureInfo.InvariantCulture,
        $"""
        <RelOp NodeId="0" PhysicalOp="Clustered Index Scan" LogicalOp="Clustered Index Scan" EstimateRows="{rowsKept}" TableCardinality="{tableRows}" EstimatedRowsRead="{tableRows}" EstimatedTotalSubtreeCost="9">
          <OutputList />
          <IndexScan Ordered="0">
            <Object Database="[Shop]" Schema="[dbo]" Table="[Orders]" Index="[PK_Orders]" IndexKind="Clustered" />
            <Predicate>
              <ScalarOperator ScalarString="[Shop].[dbo].[Orders].[Status]=N'open'">
                <Compare CompareOp="EQ">
                  <ScalarOperator><Identifier><ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Orders]" Column="Status" /></Identifier></ScalarOperator>
                  <ScalarOperator><Const ConstValue="N'open'" /></ScalarOperator>
                </Compare>
              </ScalarOperator>
            </Predicate>
          </IndexScan>
        </RelOp>
        """));

    /// <summary>A scan whose predicate wraps ShippedAt in ISNULL and compares Name with LIKE '%smith'.</summary>
    public static string Unseekable => Wrap(
        """
        <RelOp NodeId="0" PhysicalOp="Clustered Index Scan" LogicalOp="Clustered Index Scan" EstimateRows="40000" TableCardinality="50000" EstimatedTotalSubtreeCost="3">
          <OutputList />
          <IndexScan Ordered="0">
            <Object Database="[Shop]" Schema="[dbo]" Table="[Customers]" Index="[PK_Customers]" IndexKind="Clustered" />
            <Predicate>
              <ScalarOperator ScalarString="isnull([Shop].[dbo].[Customers].[ShippedAt],getdate())&gt;'2026-01-01' AND [Shop].[dbo].[Customers].[Name] like N'%smith'">
                <Logical Operation="AND">
                  <ScalarOperator>
                    <Compare CompareOp="GT">
                      <ScalarOperator>
                        <Intrinsic FunctionName="isnull">
                          <ScalarOperator><Identifier><ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Customers]" Column="ShippedAt" /></Identifier></ScalarOperator>
                          <ScalarOperator><Intrinsic FunctionName="getdate" /></ScalarOperator>
                        </Intrinsic>
                      </ScalarOperator>
                      <ScalarOperator><Const ConstValue="'2026-01-01'" /></ScalarOperator>
                    </Compare>
                  </ScalarOperator>
                  <ScalarOperator>
                    <Intrinsic FunctionName="like">
                      <ScalarOperator><Identifier><ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Customers]" Column="Name" /></Identifier></ScalarOperator>
                      <ScalarOperator><Const ConstValue="N'%smith'" /></ScalarOperator>
                    </Intrinsic>
                  </ScalarOperator>
                </Logical>
              </ScalarOperator>
            </Predicate>
          </IndexScan>
        </RelOp>
        """);

    /// <summary>
    /// A sort of half the plan's cost, a scalar function, a column without statistics, an optimizer timeout, and a
    /// memory grant warning.
    /// </summary>
    public static string Everything => Wrap(
        """
        <RelOp NodeId="0" PhysicalOp="Sort" LogicalOp="Sort" EstimateRows="1000" EstimatedTotalSubtreeCost="8">
          <OutputList />
          <Sort Distinct="0">
            <OrderBy>
              <OrderByColumn Ascending="1"><ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Orders]" Column="CreatedAt" /></OrderByColumn>
            </OrderBy>
            <RelOp NodeId="1" PhysicalOp="Compute Scalar" LogicalOp="Compute Scalar" EstimateRows="1000" EstimatedTotalSubtreeCost="4">
              <OutputList />
              <ComputeScalar>
                <DefinedValues>
                  <DefinedValue>
                    <ScalarOperator ScalarString="[Shop].[dbo].[fnTax]([Shop].[dbo].[Orders].[Total])">
                      <UserDefinedFunction FunctionName="[Shop].[dbo].[fnTax]" />
                    </ScalarOperator>
                  </DefinedValue>
                </DefinedValues>
                <RelOp NodeId="2" PhysicalOp="Table Scan" LogicalOp="Table Scan" EstimateRows="1000" TableCardinality="1000" EstimatedTotalSubtreeCost="4">
                  <OutputList />
                  <Warnings>
                    <ColumnsWithNoStatistics>
                      <ColumnReference Database="[Shop]" Schema="[dbo]" Table="[Orders]" Column="Region" />
                    </ColumnsWithNoStatistics>
                  </Warnings>
                  <TableScan Ordered="0">
                    <Object Database="[Shop]" Schema="[dbo]" Table="[Orders]" />
                  </TableScan>
                </RelOp>
              </ComputeScalar>
            </RelOp>
          </Sort>
        </RelOp>
        """,
        timeout: true,
        planWarnings: """<Warnings><MemoryGrantWarning GrantWarningKind="Excessive Grant" RequestedMemory="102400" GrantedMemory="102400" MaxUsedMemory="1024" /></Warnings>""");

    /// <summary>A plan SQL Server noted a missing index for: CustomerId =, CreatedAt &gt;, including Total.</summary>
    public static string Missing => Wrap(
        """
        <RelOp NodeId="0" PhysicalOp="Clustered Index Scan" LogicalOp="Clustered Index Scan" EstimateRows="10" TableCardinality="1000" EstimatedTotalSubtreeCost="2">
          <OutputList />
          <IndexScan Ordered="0">
            <Object Database="[Shop]" Schema="[dbo]" Table="[Orders]" Index="[PK_Orders]" IndexKind="Clustered" />
          </IndexScan>
        </RelOp>
        """,
        missing: """
        <MissingIndexes>
          <MissingIndexGroup Impact="87.5">
            <MissingIndex Database="[Shop]" Schema="[dbo]" Table="[Orders]">
              <ColumnGroup Usage="EQUALITY"><Column Name="[CustomerId]" ColumnId="2" /></ColumnGroup>
              <ColumnGroup Usage="INEQUALITY"><Column Name="[CreatedAt]" ColumnId="5" /></ColumnGroup>
              <ColumnGroup Usage="INCLUDE"><Column Name="[Total]" ColumnId="3" /></ColumnGroup>
            </MissingIndex>
          </MissingIndexGroup>
        </MissingIndexes>
        """);

    private static string Wrap(string relOp, bool timeout = false, string planWarnings = "", string missing = "") =>
        $"""
        <?xml version="1.0" encoding="utf-16"?>
        <ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan" Version="1.564" Build="15.0.4490.9">
          <BatchSequence><Batch><Statements>
            <StmtSimple StatementText="SELECT 1" StatementId="1" StatementOptmLevel="FULL"{(timeout ? " StatementOptmEarlyAbortReason=\"TimeOut\"" : "")}>
              <QueryPlan CachedPlanSize="40">
                {planWarnings}
                {missing}
                {relOp}
              </QueryPlan>
            </StmtSimple>
          </Statements></Batch></BatchSequence>
        </ShowPlanXML>
        """;
}
