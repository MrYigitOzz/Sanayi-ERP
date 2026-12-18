using SanayiOtoServis.Api.Domain;
using SanayiOtoServis.Api.Features;

namespace SanayiOtoServis.Tests;

public sealed class TotpTests
{
    // RFC 6238 test secret: ASCII "12345678901234567890".
    private const string Secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

    [Theory]
    [InlineData(59, "287082")]
    [InlineData(1111111109, "081804")]
    [InlineData(1111111111, "050471")]
    [InlineData(1234567890, "005924")]
    [InlineData(2000000000, "279037")]
    [InlineData(20000000000, "353130")]
    public void Compute_MatchesRfc6238Vectors(long unixSeconds, string expectedSixDigits)
    {
        var step = unixSeconds / 30;
        Assert.Equal(expectedSixDigits, Totp.Compute(Secret, step));
    }

    [Fact]
    public void Base32_RoundTripsArbitraryBytes()
    {
        var bytes = Enumerable.Range(0, 64).Select(x => (byte)(x * 7 + 3)).ToArray();
        Assert.Equal(bytes, Totp.Base32Decode(Totp.Base32Encode(bytes)));
    }

    [Fact]
    public void TryVerify_RejectsReplayedStep()
    {
        var step = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30;
        var code = Totp.Compute(Secret, step);
        Assert.True(Totp.TryVerify(Secret, code, null, out var matched));
        Assert.Equal(step, matched);
        Assert.False(Totp.TryVerify(Secret, code, matched, out _));
    }

    [Fact]
    public void TryVerify_AcceptsClockDriftOfOneStep()
    {
        var step = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30;
        Assert.True(Totp.TryVerify(Secret, Totp.Compute(Secret, step - 1), null, out _));
        Assert.True(Totp.TryVerify(Secret, Totp.Compute(Secret, step + 1), null, out _));
    }

    [Fact]
    public void BuildUri_ContainsIssuerSecretAndStandardParameters()
    {
        var uri = Totp.BuildUri("owner@example.com", Secret);
        Assert.StartsWith("otpauth://totp/Servis360:", uri);
        Assert.Contains($"secret={Secret}", uri);
        Assert.Contains("algorithm=SHA1", uri);
        Assert.Contains("digits=6", uri);
        Assert.Contains("period=30", uri);
    }
}

public sealed class MfaRecoveryCodeTests
{
    [Fact]
    public void Generate_ProducesTenDistinctReadableCodes()
    {
        var codes = MfaRecoveryCodes.Generate();
        Assert.Equal(10, codes.Count);
        Assert.Equal(10, codes.Distinct().Count());
        Assert.All(codes, code =>
        {
            Assert.Matches("^[A-Z2-9]{5}-[A-Z2-9]{5}$", code);
            Assert.DoesNotContain('0', code);
            Assert.DoesNotContain('O', code);
            Assert.DoesNotContain('1', code);
            Assert.DoesNotContain('I', code);
        });
    }

    [Fact]
    public void Hash_NormalizesCaseAndSeparators()
    {
        Assert.Equal(MfaRecoveryCodes.Hash("abcde-23456"), MfaRecoveryCodes.Hash("ABCDE 23456"));
        Assert.Equal(MfaRecoveryCodes.Hash("ABCDE-23456"), MfaRecoveryCodes.Hash("abcde23456"));
        Assert.NotEqual(MfaRecoveryCodes.Hash("ABCDE-23456"), MfaRecoveryCodes.Hash("ABCDE-23457"));
    }
}

public sealed class SecurePasswordTests
{
    [Fact]
    public void Generate_UsesAllCharacterClassesAndAvoidsAmbiguousCharacters()
    {
        for (var i = 0; i < 50; i++)
        {
            var password = SecurePassword.Generate();
            Assert.Equal(16, password.Length);
            Assert.Contains(password, char.IsUpper);
            Assert.Contains(password, char.IsLower);
            Assert.Contains(password, char.IsDigit);
            Assert.Contains(password, c => "!@#$%*?".Contains(c));
            Assert.DoesNotContain(password, c => "0O1lI".Contains(c));
        }
    }

    [Fact]
    public void Generate_RejectsShortLengths()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => SecurePassword.Generate(8));
    }
}

public sealed class WorkOrderTransitionTests
{
    [Theory]
    [InlineData("Received", "Diagnosis", true)]
    [InlineData("Diagnosis", "AwaitingApproval", true)]
    [InlineData("AwaitingApproval", "Approved", true)]
    [InlineData("Approved", "InProgress", true)]
    [InlineData("InProgress", "QualityCheck", true)]
    [InlineData("QualityCheck", "Completed", true)]
    [InlineData("Completed", "Delivered", true)]
    [InlineData("Received", "Delivered", false)]
    [InlineData("Delivered", "InProgress", false)]
    [InlineData("Cancelled", "Received", false)]
    public void Allowed_EnforcesWorkflow(string from, string to, bool expected)
    {
        Assert.Equal(expected, WorkshopEndpoints.Allowed(Enum.Parse<WorkOrderStatus>(from), Enum.Parse<WorkOrderStatus>(to)));
    }
}

public sealed class SubscriptionScheduleTests
{
    private static Subscription Monthly(DateTimeOffset trialEnd, decimal price = 3100m) => new()
    {
        BillingCycle = "Monthly",
        TrialEndsAt = trialEnd,
        MonthlyPrice = price
    };

    private static Subscription Yearly(DateTimeOffset trialEnd, decimal price = 31000m) => new()
    {
        BillingCycle = "Yearly",
        TrialEndsAt = trialEnd,
        MonthlyPrice = price
    };

    [Fact]
    public void FirstPeriod_MonthlyTrialEndingBeforeFifth_ProratesToFifth()
    {
        var subscription = Monthly(new DateTimeOffset(2026, 1, 2, 0, 0, 0, TimeSpan.FromHours(3)));
        var (start, end, due) = SubscriptionSchedule.FirstPeriod(subscription);

        Assert.Equal(new DateOnly(2026, 1, 2), start);
        Assert.Equal(new DateOnly(2026, 1, 5), end);
        Assert.Equal(new DateOnly(2026, 1, 5), due);
        // 3 remaining days out of a 31-day cycle.
        Assert.Equal(Math.Round(3100m * 3 / 31, 2, MidpointRounding.AwayFromZero), SubscriptionSchedule.FirstPeriodAmount(subscription, start, end));
    }

    [Fact]
    public void FirstPeriod_Yearly_CoversTwelveMonths()
    {
        var subscription = Yearly(new DateTimeOffset(2026, 3, 10, 0, 0, 0, TimeSpan.FromHours(3)));
        var (start, end, due) = SubscriptionSchedule.FirstPeriod(subscription);

        Assert.Equal(new DateOnly(2026, 3, 10), start);
        Assert.Equal(new DateOnly(2027, 3, 10), end);
        Assert.Equal(start, due);
        Assert.Equal(31000m, SubscriptionSchedule.FirstPeriodAmount(subscription, start, end));
    }

    [Fact]
    public void NextFifth_CrossesYearBoundary()
    {
        Assert.Equal(new DateOnly(2027, 1, 5), SubscriptionSchedule.NextFifth(new DateOnly(2026, 12, 5)));
    }

    [Fact]
    public void NextPeriod_Monthly_StartsAtPreviousEnd()
    {
        var subscription = Monthly(new DateTimeOffset(2026, 1, 2, 0, 0, 0, TimeSpan.FromHours(3)));
        var (start, end, due) = SubscriptionSchedule.NextPeriod(subscription, new DateOnly(2026, 1, 5));

        Assert.Equal(new DateOnly(2026, 1, 5), start);
        Assert.Equal(new DateOnly(2026, 2, 5), end);
        Assert.Equal(end, due);
    }
}
