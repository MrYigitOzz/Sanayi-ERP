using SanayiOtoServis.Api.Domain;

namespace SanayiOtoServis.Tests;

public sealed class PurchasePlanningTests
{
    [Theory]
    [InlineData(0, 0, 1)]
    [InlineData(0, 5, 10)]
    [InlineData(5, 5, 5)]
    [InlineData(4, 5, 6)]
    [InlineData(10, 5, 0)]
    public void SuggestedQuantity_TopsUpToTwiceTheReorderLevel(int onHand, int reorderLevel, int expected)
    {
        Assert.Equal(expected, PurchasePlanning.SuggestedQuantity(onHand, reorderLevel));
    }

    [Fact]
    public void SuggestedQuantity_IsCapped()
    {
        Assert.Equal(PurchasePlanning.MaxSuggestion, PurchasePlanning.SuggestedQuantity(0, 200_000));
    }
}
